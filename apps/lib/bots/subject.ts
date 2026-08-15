import { and, count, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { post, postAttachment, report, tag, topic, topicTag, user } from "../db/schema";
import { readPostAttempts } from "../forum/antispam";
import type { ReportTargetType } from "../moderation/labels";
import type { Viewer } from "../permissions";
import type {
  PostFacts,
  PostPublishedSubject,
  PostSavingSubject,
  ReportFiledSubject
} from "./types";

/**
 * Gathering lives here so that the conditions stay pure: one module talks to the database, and
 * the rules downstream of it are a function of a value.
 */

/**
 * The facts about a post that is being saved, from what the write path already holds.
 *
 * The count of publishing attempts is passed in rather than read: whether this save advances
 * the counter is the write path's decision, not the engine's — a publication does, an edit
 * does not.
 */
export async function postSavingSubject(
  viewer: Viewer,
  input: {
    body: string;
    title: string | null;
    isFirstPost: boolean;
    isEdit: boolean;
    categoryId: string;
    /** A new topic knows its tags by slug; everything else inherits the topic's. */
    tags: { slugs: string[] } | { topicId: string };
  },
  attemptsInWindow: number
): Promise<PostSavingSubject | null> {
  const author = viewer.user;
  if (!author) return null;

  const [counters, tagIds] = await Promise.all([
    db
      .select({ postsCount: user.postsCount, createdAt: user.createdAt })
      .from(user)
      .where(eq(user.id, author.id))
      .limit(1),
    resolveTagIds(input.tags)
  ]);

  return {
    trigger: "post_saving",
    post: {
      body: input.body,
      title: input.title,
      isFirstPost: input.isFirstPost,
      isEdit: input.isEdit,
      categoryId: input.categoryId,
      tagIds,
      // Attachments are linked after the post is written, so nothing can be counted here yet.
      attachmentCount: 0,
      author: {
        role: viewer.role,
        isTrusted: author.isTrusted,
        reputation: author.reputation,
        postsCount: counters[0]?.postsCount ?? 0,
        createdAt: counters[0]?.createdAt ?? new Date()
      },
      attemptsInWindow
    }
  };
}

/** The same facts, read back from the forum. The worker has no viewer and no request. */
export async function postPublishedSubject(postId: string): Promise<PostPublishedSubject | null> {
  const facts = await postFacts(postId);
  if (!facts) return null;

  return {
    trigger: "post_published",
    postId: facts.postId,
    topicId: facts.topicId,
    post: facts.post
  };
}

/**
 * A report and, when it is about a post, the post behind it. The count is of open reports on
 * the same target, this one included — which is what "more reports than three" means to the
 * admin who wrote it.
 */
export async function reportFiledSubject(reportId: string): Promise<ReportFiledSubject | null> {
  const [row] = await db
    .select({
      reason: report.reason,
      targetType: report.targetType,
      targetId: report.targetId
    })
    .from(report)
    .where(eq(report.id, reportId))
    .limit(1);

  if (!row) return null;

  const [counted] = await db
    .select({ value: count() })
    .from(report)
    .where(
      and(
        eq(report.targetType, row.targetType),
        eq(report.targetId, row.targetId),
        eq(report.state, "open")
      )
    );

  const facts = row.targetType === "post" ? await postFacts(row.targetId) : null;

  return {
    trigger: "report_filed",
    report: {
      reason: row.reason,
      targetType: row.targetType as ReportTargetType,
      targetId: row.targetId,
      openCount: counted?.value ?? 1
    },
    post: facts ? { ...facts.post, postId: facts.postId, topicId: facts.topicId } : null
  };
}

async function postFacts(
  postId: string
): Promise<{ postId: string; topicId: string; post: PostFacts } | null> {
  const [row] = await db
    .select({
      id: post.id,
      body: post.bodyMarkdown,
      position: post.position,
      editCount: post.editCount,
      topicId: topic.id,
      title: topic.title,
      categoryId: topic.categoryId,
      authorId: user.id,
      role: user.role,
      isTrusted: user.isTrusted,
      reputation: user.reputation,
      postsCount: user.postsCount,
      createdAt: user.createdAt
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .leftJoin(user, eq(user.id, post.authorId))
    .where(eq(post.id, postId))
    .limit(1);

  if (!row) return null;

  const [tagIds, attachments, attempts] = await Promise.all([
    db
      .select({ tagId: topicTag.tagId })
      .from(topicTag)
      .where(eq(topicTag.topicId, row.topicId)),
    db
      .select({ value: count() })
      .from(postAttachment)
      .where(eq(postAttachment.postId, row.id)),
    row.authorId ? readPostAttempts(row.authorId) : Promise.resolve(0)
  ]);

  return {
    postId: row.id,
    topicId: row.topicId,
    post: {
      body: row.body,
      title: row.position === 1 ? row.title : null,
      isFirstPost: row.position === 1,
      // A post read back from the forum has been edited if it says so; there is no save in
      // progress to ask about.
      isEdit: row.editCount > 0,
      categoryId: row.categoryId,
      tagIds: tagIds.map((t) => t.tagId),
      attachmentCount: attachments[0]?.value ?? 0,
      author: {
        // An author whose account is gone leaves a post behind. It is nobody's, and the
        // author conditions read it as the least trusted reader of all.
        role: row.role ?? "guest",
        isTrusted: row.isTrusted ?? false,
        reputation: row.reputation ?? 0,
        postsCount: row.postsCount ?? 0,
        createdAt: row.createdAt ?? new Date(0)
      },
      attemptsInWindow: attempts
    }
  };
}

async function resolveTagIds(tags: { slugs: string[] } | { topicId: string }): Promise<string[]> {
  if ("topicId" in tags) {
    const rows = await db
      .select({ tagId: topicTag.tagId })
      .from(topicTag)
      .where(eq(topicTag.topicId, tags.topicId));
    return rows.map((row) => row.tagId);
  }

  if (!tags.slugs.length) return [];

  // A tag a new topic invents has no row yet, so it cannot be matched on. Only the ones that
  // already exist can be.
  const rows = await db.select({ id: tag.id }).from(tag).where(inArray(tag.slug, tags.slugs));

  return rows.map((row) => row.id);
}
