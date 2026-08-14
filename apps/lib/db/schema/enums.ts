import { pgEnum } from "drizzle-orm/pg-core";

/** Гость < Участник < Модератор < Админ. Порядок значим: права сравниваются по рангу. */
export const roleEnum = pgEnum("role", ["guest", "member", "moderator", "admin"]);

/** Ранг роли. Единственное место, где порядок ролей закодирован числом. */
export const ROLE_RANK = { guest: 0, member: 1, moderator: 2, admin: 3 } as const;

export type Role = (typeof roleEnum.enumValues)[number];

/** Обычное обсуждение или вопрос-ответ, где у темы может появиться решение. */
export const categoryModeEnum = pgEnum("category_mode", ["discussion", "qa"]);

/**
 * Как категория показывает свои темы. От режима не зависит намеренно: раздел
 * «определите по фото» бывает галерейным и вопрос-ответным одновременно.
 */
export const categoryViewEnum = pgEnum("category_view", ["list", "gallery"]);

/** Видно всем / скрыто модератором / удалено. Физически строки не исчезают. */
export const contentStateEnum = pgEnum("content_state", ["visible", "hidden", "deleted"]);

/** Прошло ли содержимое премодерацию. */
export const moderationStateEnum = pgEnum("moderation_state", ["approved", "pending", "rejected"]);

export const subscriptionTargetEnum = pgEnum("subscription_target", ["topic", "category", "tag"]);

/** watching — уведомлять обо всём, tracking — только об ответах мне, muted — молчать. */
export const subscriptionLevelEnum = pgEnum("subscription_level", [
  "watching",
  "tracking",
  "muted"
]);

/** Фиксированный набор реакций. Даунвотов нет намеренно — см. решение о реакциях. */
export const reactionEnum = pgEnum("reaction_kind", [
  "like",
  "heart",
  "laugh",
  "tada",
  "confused",
  "eyes"
]);

export const REACTION_EMOJI: Record<(typeof reactionEnum.enumValues)[number], string> = {
  like: "👍",
  heart: "❤️",
  laugh: "😄",
  tada: "🎉",
  confused: "😕",
  eyes: "👀"
};

export const reportTargetEnum = pgEnum("report_target", [
  "post",
  "topic",
  "private_message",
  "user"
]);

export const reportReasonEnum = pgEnum("report_reason", [
  "spam",
  "abuse",
  "off_topic",
  "illegal",
  "other"
]);

export const reportStateEnum = pgEnum("report_state", ["open", "resolved", "rejected"]);

/** Предупреждение не ограничивает прав; мут снимает право писать; бан снимает доступ. */
export const sanctionEnum = pgEnum("sanction_kind", ["warning", "mute", "ban"]);

export const notificationTypeEnum = pgEnum("notification_type", [
  "reply",
  "quote",
  "mention",
  "reaction",
  "solution",
  "private_message",
  "watched_topic",
  "watched_category",
  "moderation",
  "badge",
  "report_resolved"
]);

export const badgeKindEnum = pgEnum("badge_kind", ["automatic", "manual"]);

export const draftKindEnum = pgEnum("draft_kind", ["topic", "post", "message"]);

export const uploadKindEnum = pgEnum("upload_kind", ["avatar", "attachment"]);

/** Как люди попадают на форум. Переключается админом в настройках. */
export const registrationModeEnum = pgEnum("registration_mode", [
  "open",
  "invite",
  "approval",
  "closed"
]);
