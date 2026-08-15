import { eq } from "drizzle-orm";
import { db } from "../db";
import { post, topic } from "../db/schema";
import { refreshAuthorCounters, refreshCategoryCounters, refreshTopicTail } from "../forum/write";
import { audit } from "../moderation/audit";
import type { BotMatch } from "./run";

/**
 * Carries out what the acting bots asked for.
 *
 * Every action here is one a moderator can already take, and it writes the very same audit
 * name — `post.hide` is `post.hide` whether a person or a bot did it. What differs is the
 * column the entry points at, so that a moderator reading the history sees which bot it was.
 *
 * The verdicts are not here: they belong to the write path, where there is still something to
 * decide. Under the worker triggers the post already exists, and a bot that carries a verdict
 * is simply carrying an action it cannot use.
 */
export async function applyBotActions(
  matches: BotMatch[],
  target: { postId: string; topicId: string; categoryId: string }
): Promise<void> {
  for (const { bot, observing } of matches) {
    if (observing) continue;

    for (const action of bot.actions) {
      switch (action.kind) {
        case "post.hide":
          await hidePost(bot.id, target, action.note);
          break;
        case "topic.lock":
          await lockTopic(bot.id, target.topicId, action.note);
          break;
        case "topic.move":
          await moveTopic(bot.id, target, action.targetCategoryId, action.note);
          break;
        // Raised separately, once there is something for a finding to point at.
        case "report.raise":
        case "verdict.refuse":
        case "verdict.review":
          break;
      }
    }
  }
}

async function hidePost(
  botId: string,
  target: { postId: string; topicId: string; categoryId: string },
  reason: string | null
): Promise<void> {
  await db.transaction(async (tx) => {
    // The author comes back from the update itself: a bot is handed the post, not the person
    // behind it, and their credit has to move with the post.
    const [hidden] = await tx
      .update(post)
      .set({ state: "hidden" })
      .where(eq(post.id, target.postId))
      .returning({ authorId: post.authorId });

    // A bot hides a post the same way a moderator does, so it owes the counters the same
    // correction: the topic drops a reply nobody can open, and its category follows.
    await refreshTopicTail(tx, target.topicId);
    await refreshCategoryCounters(tx, [target.categoryId]);
    await refreshAuthorCounters(tx, [hidden?.authorId]);

    await audit(tx, {
      botId,
      action: "post.hide",
      targetType: "post",
      targetId: target.postId,
      reason
    });
  });
}

async function lockTopic(botId: string, topicId: string, reason: string | null): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(topic)
      .set({ isLocked: true, updatedAt: new Date() })
      .where(eq(topic.id, topicId));

    await audit(tx, {
      botId,
      action: "topic.lock",
      targetType: "topic",
      targetId: topicId,
      reason
    });
  });
}

async function moveTopic(
  botId: string,
  target: { topicId: string; categoryId: string },
  destinationId: string | null,
  reason: string | null
): Promise<void> {
  // A move to nowhere, or to where the topic already is, is not a move.
  if (!destinationId || destinationId === target.categoryId) return;

  await db.transaction(async (tx) => {
    await tx
      .update(topic)
      .set({ categoryId: destinationId, updatedAt: new Date() })
      .where(eq(topic.id, target.topicId));

    // Two categories' counters drift apart on a move, so they are corrected immediately.
    await refreshCategoryCounters(tx, [target.categoryId, destinationId]);

    await audit(tx, {
      botId,
      action: "topic.move",
      targetType: "topic",
      targetId: target.topicId,
      reason,
      metadata: { from: target.categoryId, to: destinationId }
    });
  });
}
