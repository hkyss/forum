import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { category, post, topic } from "./forum";
import {
  draftKindEnum,
  reactionEnum,
  subscriptionLevelEnum,
  subscriptionTargetEnum
} from "./enums";

/** One member, no more than one reaction of each kind per post. */
export const reaction = pgTable(
  "reactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: reactionEnum("kind").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("reactions_unique").on(t.postId, t.userId, t.kind),
    index("reactions_post_idx").on(t.postId),
    index("reactions_user_idx").on(t.userId, t.createdAt)
  ]
);

export const poll = pgTable(
  "polls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topic.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    /** How many options may be chosen. 1 is an ordinary poll. */
    maxChoices: integer("max_choices").notNull().default(1),
    isAnonymous: boolean("is_anonymous").notNull().default(false),
    closesAt: timestamp("closes_at", { withTimezone: true }),
    votesCount: integer("votes_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex("polls_topic_key").on(t.topicId)]
);

export const pollOption = pgTable(
  "poll_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pollId: uuid("poll_id")
      .notNull()
      .references(() => poll.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    position: integer("position").notNull().default(0),
    votesCount: integer("votes_count").notNull().default(0)
  },
  (t) => [index("poll_options_poll_idx").on(t.pollId, t.position)]
);

export const pollVote = pgTable(
  "poll_votes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pollId: uuid("poll_id")
      .notNull()
      .references(() => poll.id, { onDelete: "cascade" }),
    optionId: uuid("option_id")
      .notNull()
      .references(() => pollOption.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("poll_votes_unique").on(t.pollId, t.optionId, t.userId),
    index("poll_votes_user_idx").on(t.userId)
  ]
);

/**
 * A subscription to a topic, a category or a tag. Polymorphic in its target: all three kinds
 * of target share a lifecycle and a set of levels.
 */
export const subscription = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    targetType: subscriptionTargetEnum("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    level: subscriptionLevelEnum("level").notNull().default("watching"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("subscriptions_unique").on(t.userId, t.targetType, t.targetId),
    index("subscriptions_target_idx").on(t.targetType, t.targetId, t.level)
  ]
);

/** A private marker. It raises no notifications — which is how it differs from a subscription. */
export const bookmark = pgTable(
  "bookmarks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("bookmarks_unique").on(t.userId, t.postId),
    index("bookmarks_user_idx").on(t.userId, t.createdAt)
  ]
);

/** Up to which post position a member has read a topic. The basis of the unread counter. */
export const topicReadState = pgTable(
  "topic_read_states",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topic.id, { onDelete: "cascade" }),
    lastReadPosition: integer("last_read_position").notNull().default(0),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.topicId] }),
    index("topic_read_states_topic_idx").on(t.topicId)
  ]
);

/** Unfinished text. Visible only to its author and living outside the feed. */
export const draft = pgTable(
  "drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: draftKindEnum("kind").notNull(),
    /** The topic being replied to, or the conversation. Empty for a draft of a new topic. */
    targetId: uuid("target_id"),
    categoryId: uuid("category_id").references(() => category.id, { onDelete: "cascade" }),
    title: text("title"),
    bodyMarkdown: text("body_markdown").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("drafts_unique").on(t.userId, t.kind, t.targetId),
    index("drafts_user_idx").on(t.userId, t.updatedAt)
  ]
);

export const reactionRelations = relations(reaction, ({ one }) => ({
  post: one(post, { fields: [reaction.postId], references: [post.id] }),
  user: one(user, { fields: [reaction.userId], references: [user.id] })
}));

export const pollRelations = relations(poll, ({ one, many }) => ({
  topic: one(topic, { fields: [poll.topicId], references: [topic.id] }),
  options: many(pollOption),
  votes: many(pollVote)
}));

export const pollOptionRelations = relations(pollOption, ({ one, many }) => ({
  poll: one(poll, { fields: [pollOption.pollId], references: [poll.id] }),
  votes: many(pollVote)
}));

export const pollVoteRelations = relations(pollVote, ({ one }) => ({
  poll: one(poll, { fields: [pollVote.pollId], references: [poll.id] }),
  option: one(pollOption, { fields: [pollVote.optionId], references: [pollOption.id] }),
  user: one(user, { fields: [pollVote.userId], references: [user.id] })
}));

export const bookmarkRelations = relations(bookmark, ({ one }) => ({
  user: one(user, { fields: [bookmark.userId], references: [user.id] }),
  post: one(post, { fields: [bookmark.postId], references: [post.id] })
}));

export const topicReadStateRelations = relations(topicReadState, ({ one }) => ({
  user: one(user, { fields: [topicReadState.userId], references: [user.id] }),
  topic: one(topic, { fields: [topicReadState.topicId], references: [topic.id] })
}));

export const subscriptionRelations = relations(subscription, ({ one }) => ({
  user: one(user, { fields: [subscription.userId], references: [user.id] })
}));

export const draftRelations = relations(draft, ({ one }) => ({
  user: one(user, { fields: [draft.userId], references: [user.id] }),
  category: one(category, { fields: [draft.categoryId], references: [category.id] })
}));
