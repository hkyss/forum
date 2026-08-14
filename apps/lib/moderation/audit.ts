import { db } from "../db";
import { moderationAction } from "../db/schema";

/** Транзакция или сам клиент — аудит одинаково пишется и там, и там. */
export type Executor = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

/**
 * Неизменяемый след действия модератора или админа. Живёт отдельным модулем,
 * потому что писать его обязаны все, кто меняет чужое или общее: и модерация
 * сообщений, и правка категорий.
 *
 * Вызывается внутри той же транзакции, что и само изменение, — тогда действие
 * без следа невозможно по построению, а не по договорённости.
 */
export async function audit(
  tx: Executor,
  input: {
    actorId: string;
    /** Машинное имя: topic.lock, post.hide, category.update. */
    action: string;
    targetType: string;
    targetId: string;
    reason?: string | null;
    /** Снимок того, что изменилось: до и после. */
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await tx.insert(moderationAction).values({
    actorId: input.actorId,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason ?? null,
    metadata: input.metadata ?? null
  });
}
