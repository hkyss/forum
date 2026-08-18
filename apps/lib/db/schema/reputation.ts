import { relations } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * An event that changed reputation. A member's reputation is the sum of these rows, and the
 * users.reputation field is only its cache: that way an award can be undone along with its
 * cause.
 */
export const reputationEvent = pgTable(
  "reputation_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The machine name of the rule: post.reaction, topic.solution, post.deleted. */
    source: text("source").notNull(),
    sourceId: text("source_id"),
    points: integer("points").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("reputation_events_user_idx").on(t.userId, t.createdAt),
    // The same event must not award points twice.
    uniqueIndex("reputation_events_unique").on(t.userId, t.source, t.sourceId)
  ]
);

export const badge = pgTable(
  "badges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    /** One emoji. The badge has to be recognisable in a row of twenty of them. */
    icon: text("icon"),
    color: text("color"),
    /**
     * What the badge is granted for: one metric and the value it must reach. Empty only on a
     * retired badge — a live one without a rule could never be earned by anyone.
     */
    rule: jsonb("rule").$type<{ metric: string; threshold: number }>(),
    /** How many hold it. Recomputed from the holders, since a rule change can lower it. */
    awardedCount: integer("awarded_count").notNull().default(0),
    /** Retired: no longer awarded, still held by everyone it reached — see ADR 0011. */
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex("badges_slug_key").on(t.slug)]
);

export const userBadge = pgTable(
  "user_badges",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    badgeId: uuid("badge_id")
      .notNull()
      .references(() => badge.id, { onDelete: "cascade" }),
    awardedAt: timestamp("awarded_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.badgeId] }),
    index("user_badges_badge_idx").on(t.badgeId)
  ]
);

export const reputationEventRelations = relations(reputationEvent, ({ one }) => ({
  user: one(user, { fields: [reputationEvent.userId], references: [user.id] })
}));

export const badgeRelations = relations(badge, ({ many }) => ({
  holders: many(userBadge)
}));

export const userBadgeRelations = relations(userBadge, ({ one }) => ({
  user: one(user, { fields: [userBadge.userId], references: [user.id] }),
  badge: one(badge, { fields: [userBadge.badgeId], references: [badge.id] })
}));
