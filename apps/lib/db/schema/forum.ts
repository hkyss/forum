import { relations, sql } from "drizzle-orm";
import {
  boolean,
  customType,
  type AnyPgColumn,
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
import {
  categoryModeEnum,
  categoryViewEnum,
  contentStateEnum,
  moderationStateEnum,
  roleEnum
} from "./enums";

/** A Postgres full-text vector. The database fills it in; the application never writes it. */
export const tsvector = customType<{ data: string; driverData: string }>({
  dataType: () => "tsvector"
});

/**
 * A section of the forum. The depth is limited to two levels on purpose: it lets access be
 * decided without recursion over a tree.
 */
export const category = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    parentId: uuid("parent_id").references((): AnyPgColumn => category.id, {
      onDelete: "restrict"
    }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    color: text("color"),
    icon: text("icon"),
    position: integer("position").notNull().default(0),
    mode: categoryModeEnum("mode").notNull().default("discussion"),
    /** List or gallery. Independent of the mode — see CONTEXT.md. */
    view: categoryViewEnum("view").notNull().default("list"),

    /** The minimum role for each of the three actions. See ADR 0003. */
    minRoleRead: roleEnum("min_role_read").notNull().default("guest"),
    minRoleCreateTopic: roleEnum("min_role_create_topic").notNull().default("member"),
    minRoleReply: roleEnum("min_role_reply").notNull().default("member"),

    isArchived: boolean("is_archived").notNull().default(false),

    topicsCount: integer("topics_count").notNull().default(0),
    postsCount: integer("posts_count").notNull().default(0),
    lastPostAt: timestamp("last_post_at", { withTimezone: true }),
    lastTopicId: uuid("last_topic_id"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("categories_slug_key").on(t.slug),
    index("categories_parent_idx").on(t.parentId, t.position)
  ]
);

/** A moderator of one category. Global moderators do not appear here. */
export const categoryModerator = pgTable(
  "category_moderators",
  {
    categoryId: uuid("category_id")
      .notNull()
      .references(() => category.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    primaryKey({ columns: [t.categoryId, t.userId] }),
    index("category_moderators_user_idx").on(t.userId)
  ]
);

export const tag = pgTable(
  "tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    color: text("color"),
    topicsCount: integer("topics_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex("tags_slug_key").on(t.slug), index("tags_topics_count_idx").on(t.topicsCount)]
);

export const topic = pgTable(
  "topics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => category.id, { onDelete: "restrict" }),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    /** The address of the topic: the beginning of the identifier, and nothing else. */
    slug: text("slug").notNull(),
    /**
     * The address this topic had while addresses were made of titles. Set once, by the
     * migration that shortened them, and never written again — links from search engines and
     * from other people's posts still arrive at it and have to lead somewhere.
     */
    formerSlug: text("former_slug"),

    state: contentStateEnum("state").notNull().default("visible"),
    moderationState: moderationStateEnum("moderation_state").notNull().default("approved"),
    isPinned: boolean("is_pinned").notNull().default(false),
    isLocked: boolean("is_locked").notNull().default(false),

    /**
     * The cover for the gallery view: the first image of the first post. Stored rather than
     * derived on read — otherwise a topic list would parse every topic's markdown.
     */
    coverUrl: text("cover_url"),

    /** A solution exists only in categories whose mode is qa. */
    solutionPostId: uuid("solution_post_id"),
    solvedAt: timestamp("solved_at", { withTimezone: true }),

    postsCount: integer("posts_count").notNull().default(0),
    viewsCount: integer("views_count").notNull().default(0),
    participantsCount: integer("participants_count").notNull().default(1),

    lastPostAt: timestamp("last_post_at", { withTimezone: true }).notNull().defaultNow(),
    lastPostId: uuid("last_post_id"),
    lastPosterId: text("last_poster_id").references(() => user.id, { onDelete: "set null" }),
    /** The moment the feed sorts by. Differs from lastPostAt when topics are merged. */
    bumpedAt: timestamp("bumped_at", { withTimezone: true }).notNull().defaultNow(),

    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedById: text("deleted_by_id").references(() => user.id, { onDelete: "set null" }),
    deleteReason: text("delete_reason"),

    /**
     * The topic this one was merged into. The row itself stays forever: links from search
     * engines and from other people's posts travel to its address, and they have to lead to
     * wherever the conversation now lives.
     */
    mergedIntoId: uuid("merged_into_id").references((): AnyPgColumn => topic.id, {
      onDelete: "set null"
    }),
    mergedAt: timestamp("merged_at", { withTimezone: true }),

    /**
     * The topic this one repeats.
     *
     * Not the same thing as a merge, and deliberately so. A merge moves the posts and leaves an
     * address behind; a duplicate leaves everything where it is. The topic stays readable and
     * keeps its replies — which frequently hold something the original never got — and gains a
     * lock and a pointer. Which of the two a moderator wants depends on whether the second
     * conversation is worth keeping, and only they can answer that.
     */
    duplicateOfId: uuid("duplicate_of_id").references((): AnyPgColumn => topic.id, {
      onDelete: "set null"
    }),
    markedDuplicateAt: timestamp("marked_duplicate_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),

    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): ReturnType<typeof sql> => sql`to_tsvector('forum_search', coalesce(${topic.title}, ''))`
    )
  },
  (t) => [
    uniqueIndex("topics_slug_key").on(t.slug),
    // Addresses were unique when they were titles, and a lookup by one has to stay a lookup
    // for one row. Rows that never had an older address hold null, and nulls do not collide.
    uniqueIndex("topics_former_slug_key").on(t.formerSlug),
    // The main index for a topic list: pinned on top, then by recency.
    index("topics_category_feed_idx").on(t.categoryId, t.state, t.isPinned, t.bumpedAt),
    index("topics_feed_idx").on(t.state, t.bumpedAt),
    // The "most discussed" sort: same leading columns as the feed, ordered by volume instead.
    index("topics_discussed_idx").on(t.state, t.isPinned, t.postsCount),
    index("topics_author_idx").on(t.authorId, t.createdAt),
    // Reading a duplicate means following its pointer, and the semantic queries skip
    // duplicates outright, so both want this column indexed.
    index("topics_duplicate_of_idx").on(t.duplicateOfId),
    index("topics_search_idx").using("gin", t.searchVector),
    index("topics_title_trgm_idx").using("gin", sql`${t.title} gin_trgm_ops`)
  ]
);

export const topicTag = pgTable(
  "topic_tags",
  {
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topic.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" })
  },
  (t) => [primaryKey({ columns: [t.topicId, t.tagId] }), index("topic_tags_tag_idx").on(t.tagId)]
);

export const post = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topic.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),

    /**
     * A monotonic post position within the topic, starting at 1. It is also the anchor of a
     * permanent link and the reference point for what has been read. See ADR 0002.
     */
    position: integer("position").notNull(),

    bodyMarkdown: text("body_markdown").notNull(),
    /** Rendered and sanitised HTML. A cache, rebuildable from the markdown. */
    bodyHtml: text("body_html").notNull(),

    replyToPostId: uuid("reply_to_post_id").references((): AnyPgColumn => post.id, {
      onDelete: "set null"
    }),

    state: contentStateEnum("state").notNull().default("visible"),
    moderationState: moderationStateEnum("moderation_state").notNull().default("approved"),

    reactionsCount: integer("reactions_count").notNull().default(0),
    editCount: integer("edit_count").notNull().default(0),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    editedById: text("edited_by_id").references(() => user.id, { onDelete: "set null" }),

    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedById: text("deleted_by_id").references(() => user.id, { onDelete: "set null" }),
    deleteReason: text("delete_reason"),

    ipAddress: text("ip_address"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),

    searchVector: tsvector("search_vector").generatedAlwaysAs(
      (): ReturnType<typeof sql> =>
        sql`to_tsvector('forum_search', coalesce(${post.bodyMarkdown}, ''))`
    )
  },
  (t) => [
    uniqueIndex("posts_topic_position_key").on(t.topicId, t.position),
    index("posts_topic_idx").on(t.topicId, t.state, t.position),
    index("posts_author_idx").on(t.authorId, t.createdAt),
    index("posts_pending_idx").on(t.moderationState, t.createdAt),
    index("posts_search_idx").using("gin", t.searchVector)
  ]
);

/** Edit history. It keeps the text from BEFORE an edit, so the current version lives only in post. */
export const postRevision = pgTable(
  "post_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    editorId: text("editor_id").references(() => user.id, { onDelete: "set null" }),
    bodyMarkdown: text("body_markdown").notNull(),
    editReason: text("edit_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("post_revisions_post_idx").on(t.postId, t.createdAt)]
);

export const categoryRelations = relations(category, ({ one, many }) => ({
  parent: one(category, {
    fields: [category.parentId],
    references: [category.id],
    relationName: "category_parent"
  }),
  children: many(category, { relationName: "category_parent" }),
  topics: many(topic),
  moderators: many(categoryModerator)
}));

export const categoryModeratorRelations = relations(categoryModerator, ({ one }) => ({
  category: one(category, {
    fields: [categoryModerator.categoryId],
    references: [category.id]
  }),
  user: one(user, { fields: [categoryModerator.userId], references: [user.id] })
}));

export const topicRelations = relations(topic, ({ one, many }) => ({
  category: one(category, { fields: [topic.categoryId], references: [category.id] }),
  author: one(user, { fields: [topic.authorId], references: [user.id] }),
  lastPoster: one(user, {
    fields: [topic.lastPosterId],
    references: [user.id],
    relationName: "topic_last_poster"
  }),
  posts: many(post),
  tags: many(topicTag)
}));

export const topicTagRelations = relations(topicTag, ({ one }) => ({
  topic: one(topic, { fields: [topicTag.topicId], references: [topic.id] }),
  tag: one(tag, { fields: [topicTag.tagId], references: [tag.id] })
}));

export const tagRelations = relations(tag, ({ many }) => ({
  topics: many(topicTag)
}));

export const postRelations = relations(post, ({ one, many }) => ({
  topic: one(topic, { fields: [post.topicId], references: [topic.id] }),
  author: one(user, { fields: [post.authorId], references: [user.id] }),
  replyTo: one(post, {
    fields: [post.replyToPostId],
    references: [post.id],
    relationName: "post_reply_to"
  }),
  revisions: many(postRevision)
}));

export const postRevisionRelations = relations(postRevision, ({ one }) => ({
  post: one(post, { fields: [postRevision.postId], references: [post.id] }),
  editor: one(user, { fields: [postRevision.editorId], references: [user.id] })
}));
