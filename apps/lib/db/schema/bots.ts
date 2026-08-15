import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid
} from "drizzle-orm/pg-core";
import { BOT_ACTIONS, BOT_CONDITIONS } from "../../bots/labels";
import { user } from "./auth";
import { category, tag } from "./forum";
import { botModeEnum, botTriggerEnum, reportReasonEnum } from "./enums";

/**
 * The vocabularies are plain text rather than database enums on purpose: the catalogue in
 * `docs/architecture/bots.md` is meant to grow by a line of code and a line of message
 * catalogue, not by a migration. The same reasoning already applies to
 * `moderation_actions.action`.
 *
 * They are declared in lib/bots/labels.ts, which the builder in the browser also reads, and
 * imported here so that the two cannot drift apart.
 */
export { BOT_ACTIONS, BOT_CONDITIONS } from "../../bots/labels";
export type { BotActionKind, BotConditionKind } from "../../bots/labels";

/**
 * A rule the forum runs on itself. A bot is not a member and holds no account: it is named,
 * configured and switched by an admin, and it acts under its own identity.
 */
export const bot = pgTable(
  "bots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Data, not a catalogue string — an admin renames a pre-installed bot at will. */
    name: text("name").notNull(),
    /**
     * What an author is told when this bot refuses their post. One language, the admin's own —
     * it is data, like the name. Empty falls back to the key below, and failing that to the
     * generic wording. The bot itself is never named to the author.
     */
    explanation: text("explanation"),
    /**
     * A key from the message catalogue, so that a pre-installed bot can refuse in the reader's
     * language the way the checks it replaced used to. Only pre-installed bots carry one, and
     * an admin's own text overrides it. Plain text rather than a typed reference: the schema
     * has no business importing the error vocabulary.
     */
    explanationKey: text("explanation_key"),
    trigger: botTriggerEnum("trigger").notNull(),
    /** A new bot starts out watching: it is meant to be read before it is trusted. */
    mode: botModeEnum("mode").notNull().default("observing"),
    /** Where it came from. Pre-installed bots arrive from a migration, already active. */
    isPreinstalled: boolean("is_preinstalled").notNull().default(false),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    /**
     * A deleted bot retires rather than disappears, the way a revoked invite does: it leaves
     * the list and stops firing, and a year of audit entries stays readable.
     */
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("bots_dispatch_idx").on(t.trigger, t.mode, t.retiredAt)]
);

/**
 * One requirement a bot places on what its trigger brought it. Every condition of a bot must
 * hold at once — there is no OR and no nesting, so two rules mean two bots.
 *
 * The parameter columns are deliberately narrow rather than a bag of JSON: a threshold is a
 * number, a yes/no is a boolean, and a word list is a list of strings. Categories and tags are
 * not here at all — they are references, and they live in their own tables so the database can
 * hold them to account.
 */
export const botCondition = pgTable(
  "bot_conditions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    botId: uuid("bot_id")
      .notNull()
      .references(() => bot.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: BOT_CONDITIONS }).notNull(),
    /** A threshold, a count, a number of days. */
    numberValue: integer("number_value"),
    /** The yes/no of `author.trusted`. */
    flagValue: boolean("flag_value"),
    /** Word lists, role names, report reasons — and the single pattern of `content.regex`. */
    textValues: text("text_values").array(),
    position: integer("position").notNull().default(0)
  },
  (t) => [index("bot_conditions_bot_idx").on(t.botId, t.position)]
);

/**
 * The categories of a `placement.categoryIn` condition.
 *
 * The reference restricts rather than cascades, exactly as a topic's category does: a cascade
 * would quietly shorten the list, and a condition whose list has emptied cannot say whether it
 * now means nothing or everything. Restricting turns that into an honest refusal to delete a
 * category some bot still depends on.
 */
export const botConditionCategory = pgTable(
  "bot_condition_categories",
  {
    conditionId: uuid("condition_id")
      .notNull()
      .references(() => botCondition.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => category.id, { onDelete: "restrict" })
  },
  (t) => [
    primaryKey({ columns: [t.conditionId, t.categoryId] }),
    index("bot_condition_categories_category_idx").on(t.categoryId)
  ]
);

/** The tags of a `placement.tagIn` condition. Restricts for the same reason as the categories. */
export const botConditionTag = pgTable(
  "bot_condition_tags",
  {
    conditionId: uuid("condition_id")
      .notNull()
      .references(() => botCondition.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tag.id, { onDelete: "restrict" })
  },
  (t) => [
    primaryKey({ columns: [t.conditionId, t.tagId] }),
    index("bot_condition_tags_tag_idx").on(t.tagId)
  ]
);

/**
 * One thing a bot does when all of its conditions hold. Verdicts from several bots collapse
 * into the strictest; everything else simply applies.
 */
export const botAction = pgTable(
  "bot_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    botId: uuid("bot_id")
      .notNull()
      .references(() => bot.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: BOT_ACTIONS }).notNull(),
    /** The reason a `report.raise` files under. */
    reason: reportReasonEnum("reason"),
    /** Where `topic.move` moves the topic. Restricts, as the condition's categories do. */
    targetCategoryId: uuid("target_category_id").references(() => category.id, {
      onDelete: "restrict"
    }),
    /** The detail a `report.raise` carries into the moderator's queue. */
    note: text("note"),
    position: integer("position").notNull().default(0)
  },
  (t) => [
    index("bot_actions_bot_idx").on(t.botId, t.position),
    index("bot_actions_target_category_idx").on(t.targetCategoryId)
  ]
);

export const botRelations = relations(bot, ({ one, many }) => ({
  createdBy: one(user, { fields: [bot.createdById], references: [user.id] }),
  conditions: many(botCondition),
  actions: many(botAction)
}));

export const botConditionRelations = relations(botCondition, ({ one, many }) => ({
  bot: one(bot, { fields: [botCondition.botId], references: [bot.id] }),
  categories: many(botConditionCategory),
  tags: many(botConditionTag)
}));

export const botConditionCategoryRelations = relations(botConditionCategory, ({ one }) => ({
  condition: one(botCondition, {
    fields: [botConditionCategory.conditionId],
    references: [botCondition.id]
  }),
  category: one(category, {
    fields: [botConditionCategory.categoryId],
    references: [category.id]
  })
}));

export const botConditionTagRelations = relations(botConditionTag, ({ one }) => ({
  condition: one(botCondition, {
    fields: [botConditionTag.conditionId],
    references: [botCondition.id]
  }),
  tag: one(tag, { fields: [botConditionTag.tagId], references: [tag.id] })
}));

export const botActionRelations = relations(botAction, ({ one }) => ({
  bot: one(bot, { fields: [botAction.botId], references: [bot.id] }),
  targetCategory: one(category, {
    fields: [botAction.targetCategoryId],
    references: [category.id]
  })
}));
