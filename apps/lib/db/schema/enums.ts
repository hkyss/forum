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

/**
 * A report from a watching bot is `observed`: it is kept so the admin can see what the bot
 * would have caught, and it stays out of the moderator's queue.
 */
export const reportStateEnum = pgEnum("report_state", ["open", "resolved", "rejected", "observed"]);

/** Off is silent, observing evaluates without acting, active acts. */
export const botModeEnum = pgEnum("bot_mode", ["off", "observing", "active"]);

/**
 * What a bot listens for. Whether it runs inside the write path or in the worker follows from
 * the trigger — see ADR 0008. A topic is not a trigger of its own: its first post is a post.
 */
export const botTriggerEnum = pgEnum("bot_trigger", [
  /** A post's text is saved — published or edited. Synchronous, and may still refuse. */
  "post_saving",
  /** A post made it through. In the worker. */
  "post_published",
  /** A member filed a report. A bot's own report is deliberately not a trigger. */
  "report_filed"
]);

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

/**
 * What a letter the forum sends is for. Deliberately not a database enum: a new kind of
 * letter arrives together with the code that sends it, and adding one should not cost a
 * migration.
 */
export const EMAIL_KINDS = [
  "verification",
  "password_reset",
  "invite",
  "notification",
  "private_message",
  "digest"
] as const;

export type EmailKind = (typeof EMAIL_KINDS)[number];

/**
 * queued — handed to the worker and not yet settled; blocked — sending is off, or the address
 * is outside the allowlist; failed — the mail server refused it.
 */
export const EMAIL_STATES = ["queued", "sent", "blocked", "failed"] as const;

export type EmailState = (typeof EMAIL_STATES)[number];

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
