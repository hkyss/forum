/**
 * The vocabulary itself, with no server dependency at all. The separate module exists for that
 * reason: the bot builder is a client component, and importing the schema would drag drizzle
 * and the whole database layer into the browser bundle. The schema imports these lists rather
 * than declaring its own — one source of truth, not two that agree by hand.
 *
 * The wording of every entry lives in the message catalogue under `bots.conditions`,
 * `bots.actions` and `bots.triggers`. What each one means is catalogued in
 * docs/architecture/bots.md.
 */
export const BOT_TRIGGERS = ["post_saving", "post_published", "report_filed"] as const;

export type BotTrigger = (typeof BOT_TRIGGERS)[number];

export const BOT_CONDITIONS = [
  "content.words",
  "content.regex",
  "content.shorterThan",
  "content.longerThan",
  "content.moreLinksThan",
  "content.moreAttachmentsThan",
  "title.words",
  "title.shorterThan",
  "title.longerThan",
  "author.roleIn",
  "author.trusted",
  "author.reputationBelow",
  "author.postsBelow",
  "author.newerThanDays",
  "placement.categoryIn",
  "placement.tagIn",
  "placement.isFirstPost",
  "placement.isEdit",
  "rate.attemptsAbove",
  "report.reasonIn",
  "report.countAbove"
] as const;

export type BotConditionKind = (typeof BOT_CONDITIONS)[number];

export const BOT_ACTIONS = [
  "verdict.refuse",
  "verdict.review",
  "post.hide",
  "topic.lock",
  "topic.move",
  "report.raise"
] as const;

export type BotActionKind = (typeof BOT_ACTIONS)[number];

/** What a condition needs filling in. It decides which field the builder shows. */
export type ConditionShape =
  "number" | "flag" | "words" | "pattern" | "roles" | "reasons" | "categories" | "tags";

export const CONDITION_SHAPE: Record<BotConditionKind, ConditionShape> = {
  "content.words": "words",
  "content.regex": "pattern",
  "content.shorterThan": "number",
  "content.longerThan": "number",
  "content.moreLinksThan": "number",
  "content.moreAttachmentsThan": "number",
  "title.words": "words",
  "title.shorterThan": "number",
  "title.longerThan": "number",
  "author.roleIn": "roles",
  "author.trusted": "flag",
  "author.reputationBelow": "number",
  "author.postsBelow": "number",
  "author.newerThanDays": "number",
  "placement.categoryIn": "categories",
  "placement.tagIn": "tags",
  "placement.isFirstPost": "flag",
  "placement.isEdit": "flag",
  "rate.attemptsAbove": "number",
  "report.reasonIn": "reasons",
  "report.countAbove": "number"
};

/**
 * Which triggers a condition can be answered under. Offering an admin a question that can
 * never be answered is worse than not offering it: the bot would look configured and stay
 * silent forever.
 */
export const CONDITION_TRIGGERS: Record<BotConditionKind, readonly BotTrigger[]> = {
  "content.words": BOT_TRIGGERS,
  "content.regex": BOT_TRIGGERS,
  "content.shorterThan": BOT_TRIGGERS,
  "content.longerThan": BOT_TRIGGERS,
  "content.moreLinksThan": BOT_TRIGGERS,
  // Attachments are linked after a post is written, so this is unanswerable while it is saved.
  "content.moreAttachmentsThan": ["post_published", "report_filed"],
  "title.words": BOT_TRIGGERS,
  "title.shorterThan": BOT_TRIGGERS,
  "title.longerThan": BOT_TRIGGERS,
  "author.roleIn": BOT_TRIGGERS,
  "author.trusted": BOT_TRIGGERS,
  "author.reputationBelow": BOT_TRIGGERS,
  "author.postsBelow": BOT_TRIGGERS,
  "author.newerThanDays": BOT_TRIGGERS,
  "placement.categoryIn": BOT_TRIGGERS,
  "placement.tagIn": BOT_TRIGGERS,
  "placement.isFirstPost": BOT_TRIGGERS,
  "placement.isEdit": BOT_TRIGGERS,
  "rate.attemptsAbove": BOT_TRIGGERS,
  "report.reasonIn": ["report_filed"],
  "report.countAbove": ["report_filed"]
};

/** What an action needs filling in, if anything. */
export type ActionShape = "none" | "report" | "category";

export const ACTION_SHAPE: Record<BotActionKind, ActionShape> = {
  "verdict.refuse": "none",
  "verdict.review": "none",
  "post.hide": "none",
  "topic.lock": "none",
  "topic.move": "category",
  "report.raise": "report"
};

/**
 * Which actions a trigger can carry out. The verdicts belong to the write path, where
 * publication is still being decided; the rest need a post that already exists.
 */
export const ACTIONS_FOR_TRIGGER: Record<BotTrigger, readonly BotActionKind[]> = {
  post_saving: ["verdict.refuse", "verdict.review", "report.raise"],
  post_published: ["post.hide", "topic.lock", "topic.move", "report.raise"],
  report_filed: ["post.hide", "topic.lock", "topic.move", "report.raise"]
};

export function conditionsForTrigger(trigger: BotTrigger): BotConditionKind[] {
  return BOT_CONDITIONS.filter((kind) => CONDITION_TRIGGERS[kind].includes(trigger));
}

/**
 * The name of a kind in the message catalogue.
 *
 * A kind keeps its dots — `post.hide` is the very name a moderator's action writes into the
 * audit, and ADR 0008 says the two must not drift — but next-intl reads a dot as nesting, so
 * the catalogue spells the same kind with underscores.
 */
export function messageKey(kind: BotConditionKind | BotActionKind): string {
  return kind.replace(/\./g, "_");
}
