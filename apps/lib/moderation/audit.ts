import { db } from "../db";
import { moderationAction } from "../db/schema";

/** A transaction or the client itself — an audit entry is written the same in both. */
export type Executor = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

/**
 * The immutable trace of a moderator, admin or bot action. It lives in its own module because
 * everyone who changes what is somebody else's or shared has to write one: post moderation and
 * category edits alike.
 *
 * Called inside the same transaction as the change itself — then an action without a trace is
 * impossible by construction rather than by agreement.
 *
 * Exactly one of `actorId` and `botId` is given; the database holds that to at most one, since
 * a person's reference is cleared when they leave and a bot's is not — see ADR 0008.
 */
export async function audit(
  tx: Executor,
  input: {
    actorId?: string | null;
    botId?: string | null;
    /** The machine name: topic.lock, post.hide, category.update. */
    action: string;
    targetType: string;
    targetId: string;
    reason?: string | null;
    /** A snapshot of what changed: before and after. */
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(moderationAction).values({
    actorId: input.actorId ?? null,
    botId: input.botId ?? null,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason ?? null,
    metadata: input.metadata ?? null
  });
}
