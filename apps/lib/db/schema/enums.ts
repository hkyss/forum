import { pgEnum } from "drizzle-orm/pg-core";

/** Guest < Member < Moderator < Admin. The order matters: rights compare by rank. */
export const roleEnum = pgEnum("role", ["guest", "member", "moderator", "admin"]);

/** A role's rank. The only place where the order of roles is encoded as a number. */
export const ROLE_RANK = { guest: 0, member: 1, moderator: 2, admin: 3 } as const;

export type Role = (typeof roleEnum.enumValues)[number];

/** An ordinary discussion, or question-and-answer where a topic may gain a solution. */
export const categoryModeEnum = pgEnum("category_mode", ["discussion", "qa"]);

/**
 * How a category shows its topics. Independent of the mode on purpose: an "identify this from
 * a photo" section is a gallery and question-and-answer at the same time.
 */
export const categoryViewEnum = pgEnum("category_view", ["list", "gallery"]);

/** Visible to all / hidden by a moderator / deleted. Rows never physically disappear. */
export const contentStateEnum = pgEnum("content_state", ["visible", "hidden", "deleted"]);

/** Whether the content passed pre-moderation. */
export const moderationStateEnum = pgEnum("moderation_state", ["approved", "pending", "rejected"]);

export const subscriptionTargetEnum = pgEnum("subscription_target", ["topic", "category", "tag"]);

/** watching notifies about everything, tracking only about replies to me, muted about nothing. */
export const subscriptionLevelEnum = pgEnum("subscription_level", [
  "watching",
  "tracking",
  "muted"
]);

/** The fixed set of reactions. There are deliberately no downvotes. */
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

/** A warning restricts nothing; a mute removes writing; a ban removes access. */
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

/** How people get onto the forum. Switched by an admin in the settings. */
export const registrationModeEnum = pgEnum("registration_mode", [
  "open",
  "invite",
  "approval",
  "closed"
]);
