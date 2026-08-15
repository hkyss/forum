import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
  bot,
  category,
  membershipRequest,
  moderationAction,
  post,
  report,
  sanction,
  topic,
  user,
  type reportReasonEnum,
  type reportTargetEnum,
  type sanctionEnum
} from "../db/schema";
import { consumeRate } from "../forum/antispam";
import { notifyOne } from "../notifications/dispatch";
import { isModeratorOf, type Viewer } from "../permissions";
import { enqueue, QUEUE } from "../queue";
import { audit } from "./audit";
import { describeTarget } from "./target";
import {
  refreshAuthorCounters,
  refreshCategoryCounters,
  refreshTopicTail,
  type WriteResult
} from "../forum/write";
import { err } from "../errors";

type SanctionKind = (typeof sanctionEnum.enumValues)[number];
type ReportTarget = (typeof reportTargetEnum.enumValues)[number];
type ReportReason = (typeof reportReasonEnum.enumValues)[number];

async function requireModeratorOfTopic(
  viewer: Viewer,
  topicId: string
): Promise<{ categoryId: string; authorId: string | null; slug: string } | null> {
  const [row] = await db
    .select({ categoryId: topic.categoryId, authorId: topic.authorId, slug: topic.slug })
    .from(topic)
    .where(eq(topic.id, topicId))
    .limit(1);

  if (!row) return null;
  return isModeratorOf(viewer, row.categoryId) ? row : null;
}

export async function setTopicFlags(
  viewer: Viewer,
  input: { topicId: string; isPinned?: boolean; isLocked?: boolean; reason?: string }
): Promise<WriteResult<{ slug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };

  const target = await requireModeratorOfTopic(viewer, input.topicId);
  if (!target) return { ok: false, error: err("notModeratorOfTopic") };

  await db.transaction(async (tx) => {
    await tx
      .update(topic)
      .set({
        ...(input.isPinned === undefined ? {} : { isPinned: input.isPinned }),
        ...(input.isLocked === undefined ? {} : { isLocked: input.isLocked }),
        updatedAt: new Date()
      })
      .where(eq(topic.id, input.topicId));

    await audit(tx, {
      actorId: actor.id,
      action: input.isLocked === undefined ? "topic.pin" : "topic.lock",
      targetType: "topic",
      targetId: input.topicId,
      reason: input.reason,
      metadata: { isPinned: input.isPinned, isLocked: input.isLocked }
    });
  });

  return { ok: true, value: { slug: target.slug } };
}

export async function moveTopic(
  viewer: Viewer,
  input: { topicId: string; categorySlug: string; reason?: string }
): Promise<WriteResult<{ slug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };

  const target = await requireModeratorOfTopic(viewer, input.topicId);
  if (!target) return { ok: false, error: err("notModeratorOfTopic") };

  const [destination] = await db
    .select({ id: category.id })
    .from(category)
    .where(eq(category.slug, input.categorySlug))
    .limit(1);

  if (!destination) return { ok: false, error: err("categoryNotFound") };
  if (!isModeratorOf(viewer, destination.id)) {
    return { ok: false, error: err("notModeratorOfDestination") };
  }

  await db.transaction(async (tx) => {
    await tx
      .update(topic)
      .set({ categoryId: destination.id, updatedAt: new Date() })
      .where(eq(topic.id, input.topicId));

    // Two categories' counters drift apart on a move, so they are corrected immediately.
    await refreshCategoryCounters(tx, [target.categoryId, destination.id]);

    await audit(tx, {
      actorId: actor.id,
      action: "topic.move",
      targetType: "topic",
      targetId: input.topicId,
      reason: input.reason,
      metadata: { from: target.categoryId, to: destination.id }
    });
  });

  if (target.authorId) {
    await notifyOne({
      userId: target.authorId,
      actorId: actor.id,
      type: "moderation",
      topicId: input.topicId,
      data: { action: "topic.move", topicSlug: target.slug, reason: input.reason ?? null }
    });
  }

  return { ok: true, value: { slug: target.slug } };
}

export async function setPostVisibility(
  viewer: Viewer,
  input: { postId: string; state: "visible" | "hidden"; reason?: string }
): Promise<WriteResult<{ topicSlug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };

  const [row] = await db
    .select({
      id: post.id,
      authorId: post.authorId,
      topicId: topic.id,
      slug: topic.slug,
      categoryId: topic.categoryId
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(eq(post.id, input.postId))
    .limit(1);

  if (!row) return { ok: false, error: err("postNotFound") };
  if (!isModeratorOf(viewer, row.categoryId)) {
    return { ok: false, error: err("notModerator") };
  }

  await db.transaction(async (tx) => {
    await tx.update(post).set({ state: input.state }).where(eq(post.id, input.postId));

    // Hiding removes a post from the topic and showing puts it back, so the tail, the totals
    // above it and the credit its author carries are recomputed either way — otherwise the
    // topic keeps counting a reply nobody can open, or stops counting one everybody can.
    await refreshTopicTail(tx, row.topicId);
    await refreshCategoryCounters(tx, [row.categoryId]);
    await refreshAuthorCounters(tx, [row.authorId]);

    await audit(tx, {
      actorId: actor.id,
      action: input.state === "hidden" ? "post.hide" : "post.show",
      targetType: "post",
      targetId: input.postId,
      reason: input.reason
    });
  });

  return { ok: true, value: { topicSlug: row.slug } };
}

/** Approving a post out of review: it becomes visible and moves the topic in the feed. */
export async function approvePost(
  viewer: Viewer,
  input: { postId: string }
): Promise<WriteResult<{ topicSlug: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };

  const [row] = await db
    .select({
      id: post.id,
      authorId: post.authorId,
      topicId: topic.id,
      slug: topic.slug,
      categoryId: topic.categoryId,
      position: post.position
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(and(eq(post.id, input.postId), eq(post.moderationState, "pending")))
    .limit(1);

  if (!row) return { ok: false, error: err("postNotFoundOrHandled") };
  if (!isModeratorOf(viewer, row.categoryId)) {
    return { ok: false, error: err("notModerator") };
  }

  const now = new Date();

  await db.transaction(async (tx) => {
    await tx.update(post).set({ moderationState: "approved" }).where(eq(post.id, input.postId));

    await tx
      .update(topic)
      .set({
        lastPostAt: now,
        lastPostId: row.id,
        bumpedAt: now,
        // The first post is the topic, so approving it approves the topic. A topic held back
        // for review is created `pending` and nothing else ever lifts that: without this the
        // conversation stays invisible to everyone but its author however the queue is worked.
        ...(row.position === 1 ? { moderationState: "approved" as const } : {})
      })
      .where(eq(topic.id, row.topicId));

    if (row.authorId) {
      // Passing review is what earns the trust. The credit is recounted rather than added to,
      // since a post can have been hidden while it waited — then approval owes it nothing.
      await tx.update(user).set({ isTrusted: true }).where(eq(user.id, row.authorId));
      await refreshAuthorCounters(tx, [row.authorId]);
    }

    await audit(tx, {
      actorId: actor.id,
      action: "post.approve",
      targetType: "post",
      targetId: input.postId
    });
  });

  return { ok: true, value: { topicSlug: row.slug } };
}

/**
 * A sanction on a member. A warning is only recorded, a mute closes writing until its
 * deadline, a ban closes access — the last of these is run by Better Auth through its own
 * columns.
 */
export async function applySanction(
  viewer: Viewer,
  input: { userId: string; kind: SanctionKind; reason: string; expiresAt?: Date | null }
): Promise<WriteResult<{ userId: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };
  if (viewer.role !== "moderator" && viewer.role !== "admin") {
    return { ok: false, error: err("sanctionsAreModeratorOnly") };
  }

  const [target] = await db
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(user.id, input.userId))
    .limit(1);

  if (!target) return { ok: false, error: err("memberNotFound") };
  if (target.role === "admin") {
    return { ok: false, error: err("noSanctionOnAdmin") };
  }
  if (target.id === actor.id) {
    return { ok: false, error: err("noSanctionOnSelf") };
  }

  await db.transaction(async (tx) => {
    await tx.insert(sanction).values({
      userId: input.userId,
      kind: input.kind,
      reason: input.reason,
      issuedById: actor.id,
      expiresAt: input.expiresAt ?? null
    });

    if (input.kind === "mute") {
      await tx
        .update(user)
        .set({ mutedUntil: input.expiresAt ?? new Date(Date.now() + 24 * 3600_000) })
        .where(eq(user.id, input.userId));
    }

    if (input.kind === "ban") {
      await tx
        .update(user)
        .set({
          banned: true,
          banReason: input.reason,
          banExpires: input.expiresAt ?? null
        })
        .where(eq(user.id, input.userId));
    }

    await audit(tx, {
      actorId: actor.id,
      action: `user.${input.kind}`,
      targetType: "user",
      targetId: input.userId,
      reason: input.reason,
      metadata: { expiresAt: input.expiresAt?.toISOString() ?? null }
    });
  });

  await notifyOne({
    userId: input.userId,
    actorId: actor.id,
    type: "moderation",
    data: { action: input.kind, reason: input.reason }
  });

  return { ok: true, value: { userId: input.userId } };
}

export async function fileReport(
  viewer: Viewer,
  input: {
    targetType: ReportTarget;
    targetId: string;
    reason: ReportReason;
    details?: string;
  }
): Promise<WriteResult<{ id: string }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: err("signInRequired") };

  // You can only report what the reporter can see: otherwise the form becomes a way to test
  // whether a post exists in a closed section.
  const target = await describeTarget(viewer, input.targetType, input.targetId);
  if (!target) return { ok: false, error: err("reportTargetMissing") };

  if (input.targetType === "user" && input.targetId === me.id) {
    return { ok: false, error: err("noReportSelf") };
  }

  // One open report per object per member: repeats only inflate the queue without adding
  // anything for a moderator.
  const [duplicate] = await db
    .select({ id: report.id })
    .from(report)
    .where(
      and(
        eq(report.reporterId, me.id),
        eq(report.targetType, input.targetType),
        eq(report.targetId, input.targetId),
        eq(report.state, "open")
      )
    )
    .limit(1);

  if (duplicate) {
    return { ok: false, error: err("alreadyReported") };
  }

  const withinRate = await consumeRate(`report:${me.id}`, 10, 3600);
  if (!withinRate) {
    return { ok: false, error: err("tooManyReports") };
  }

  const [row] = await db
    .insert(report)
    .values({
      reporterId: me.id,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      details: input.details ?? null
    })
    .returning({ id: report.id });

  /*
   * Only a member's report wakes the bots. A bot's own finding is written straight to the
   * table and never passes through here, which is exactly how bots stay deaf to one another —
   * see ADR 0008.
   */
  await enqueue(QUEUE.runBots, { trigger: "report_filed", reportId: row.id });

  return { ok: true, value: { id: row.id } };
}

export async function resolveReport(
  viewer: Viewer,
  input: { reportId: string; state: "resolved" | "rejected"; note?: string }
): Promise<WriteResult<{ id: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };
  if (viewer.role !== "moderator" && viewer.role !== "admin") {
    return { ok: false, error: err("reportsAreModeratorOnly") };
  }

  const [row] = await db
    .update(report)
    .set({
      state: input.state,
      resolvedById: actor.id,
      resolvedAt: new Date(),
      resolutionNote: input.note ?? null
    })
    .where(eq(report.id, input.reportId))
    .returning({ id: report.id, reporterId: report.reporterId });

  if (!row) return { ok: false, error: err("reportNotFound") };

  await audit(db, {
    actorId: actor.id,
    action: `report.${input.state}`,
    targetType: "report",
    targetId: input.reportId,
    reason: input.note
  });

  if (row.reporterId) {
    await notifyOne({
      userId: row.reporterId,
      actorId: actor.id,
      type: "report_resolved",
      data: { state: input.state, note: input.note ?? null }
    });
  }

  return { ok: true, value: { id: row.id } };
}

/**
 * How much is waiting in the queue. The header asks this on every render, so it counts rows
 * instead of loading them: the queue itself is what shows what they are.
 */
export async function moderationQueueCount(viewer: Viewer): Promise<number> {
  if (viewer.role !== "moderator" && viewer.role !== "admin") return 0;

  const [reports, pending, requests] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(report)
      .where(eq(report.state, "open")),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(post)
      .where(eq(post.moderationState, "pending")),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(membershipRequest)
      .where(eq(membershipRequest.state, "pending"))
  ]);

  return (reports[0]?.count ?? 0) + (pending[0]?.count ?? 0) + (requests[0]?.count ?? 0);
}

/**
 * The review queue: open reports, everything waiting for pre-moderation, and everyone waiting
 * to be let onto the forum.
 */
export async function moderationQueue(viewer: Viewer) {
  if (viewer.role !== "moderator" && viewer.role !== "admin") {
    return { reports: [], pending: [], requests: [], recent: [] };
  }

  const reports = await db
    .select({
      id: report.id,
      targetType: report.targetType,
      targetId: report.targetId,
      reason: report.reason,
      details: report.details,
      createdAt: report.createdAt,
      reporterName: user.name,
      reporterUsername: user.username,
      /** A report has one source or the other, never both — see ADR 0008. */
      botName: bot.name
    })
    .from(report)
    .leftJoin(user, eq(user.id, report.reporterId))
    .leftJoin(bot, eq(bot.id, report.botId))
    // A watching bot's findings are kept out of the queue: that is what watching means.
    .where(eq(report.state, "open"))
    .orderBy(desc(report.createdAt))
    .limit(50);

  const pending = await db
    .select({
      id: post.id,
      body: sql<string>`left(${post.bodyMarkdown}, 300)`,
      createdAt: post.createdAt,
      topicTitle: topic.title,
      topicSlug: topic.slug,
      position: post.position,
      authorName: user.name,
      authorUsername: user.username
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .leftJoin(user, eq(user.id, post.authorId))
    .where(eq(post.moderationState, "pending"))
    .orderBy(desc(post.createdAt))
    .limit(50);

  // Oldest first, unlike everything else here: the others are a stack of incidents, this is a
  // queue of people, and whoever knocked first has been standing there longest.
  const requests = await db
    .select({
      userId: membershipRequest.userId,
      note: membershipRequest.note,
      createdAt: membershipRequest.createdAt,
      name: user.name,
      username: user.username,
      emailVerified: user.emailVerified
    })
    .from(membershipRequest)
    .innerJoin(user, eq(user.id, membershipRequest.userId))
    .where(eq(membershipRequest.state, "pending"))
    .orderBy(asc(membershipRequest.createdAt))
    .limit(50);

  const recent = await db
    .select({
      id: moderationAction.id,
      action: moderationAction.action,
      targetType: moderationAction.targetType,
      targetId: moderationAction.targetId,
      reason: moderationAction.reason,
      createdAt: moderationAction.createdAt,
      actorName: user.name,
      actorUsername: user.username
    })
    .from(moderationAction)
    .leftJoin(user, eq(user.id, moderationAction.actorId))
    .orderBy(desc(moderationAction.createdAt))
    .limit(30);

  return { reports, pending, requests, recent };
}

/**
 * Letting an applicant onto the forum, or turning them away. Until it is decided they read the
 * forum but write nothing — see canWriteAtAll.
 *
 * The decision is made by the same people who work the rest of the queue: an applicant waiting
 * for the one admin to log in is an applicant who leaves.
 */
export async function decideMembership(
  viewer: Viewer,
  input: { userId: string; approve: boolean; reason?: string }
): Promise<WriteResult<{ userId: string }>> {
  const actor = viewer.user;
  if (!actor) return { ok: false, error: err("signInRequired") };
  if (viewer.role !== "moderator" && viewer.role !== "admin") {
    return { ok: false, error: err("approvalsAreModeratorOnly") };
  }

  const state = input.approve ? "approved" : "rejected";
  let decided = false;

  await db.transaction(async (tx) => {
    // The condition carries `pending` so that two moderators deciding at once produce one
    // decision and one audit entry rather than two of each.
    const rows = await tx
      .update(membershipRequest)
      .set({ state, decidedById: actor.id, decidedAt: new Date() })
      .where(
        and(eq(membershipRequest.userId, input.userId), eq(membershipRequest.state, "pending"))
      )
      .returning({ userId: membershipRequest.userId });

    if (rows.length === 0) return;
    decided = true;

    await audit(tx, {
      actorId: actor.id,
      action: input.approve ? "membership.approve" : "membership.reject",
      targetType: "user",
      targetId: input.userId,
      reason: input.reason ?? null
    });
  });

  if (!decided) return { ok: false, error: err("requestNotFoundOrHandled") };

  await notifyOne({
    userId: input.userId,
    actorId: actor.id,
    type: "moderation",
    data: { action: state === "approved" ? "membershipApproved" : "membershipRejected" }
  });

  return { ok: true, value: { userId: input.userId } };
}
