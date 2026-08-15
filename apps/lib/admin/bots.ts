import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { invalidateBots } from "../bots";
import {
  ACTION_SHAPE,
  BOT_ACTIONS,
  BOT_CONDITIONS,
  CONDITION_SHAPE,
  CONDITION_TRIGGERS,
  ACTIONS_FOR_TRIGGER,
  type BotActionKind,
  type BotConditionKind,
  type BotTrigger
} from "../bots/labels";
import { db } from "../db";
import {
  bot,
  botAction,
  botCondition,
  botConditionCategory,
  botConditionTag,
  report
} from "../db/schema";
import { err } from "../errors";
import type { WriteResult } from "../forum/write";
import { audit } from "../moderation/audit";
import type { Viewer } from "../permissions";

type Mode = "off" | "observing" | "active";
type Reason = "spam" | "abuse" | "off_topic" | "illegal" | "other";

export type BotConditionDraft = {
  kind: BotConditionKind;
  numberValue?: number | null;
  flagValue?: boolean | null;
  textValues?: string[] | null;
  categoryIds?: string[];
  tagIds?: string[];
};

export type BotActionDraft = {
  kind: BotActionKind;
  reason?: Reason | null;
  targetCategoryId?: string | null;
  note?: string | null;
};

export type BotDraft = {
  name: string;
  explanation?: string | null;
  trigger: BotTrigger;
  mode: Mode;
  conditions: BotConditionDraft[];
  actions: BotActionDraft[];
};

export type AdminBot = {
  id: string;
  name: string;
  explanation: string | null;
  explanationKey: string | null;
  trigger: BotTrigger;
  mode: Mode;
  isPreinstalled: boolean;
  conditions: (BotConditionDraft & { id: string })[];
  actions: BotActionDraft[];
  /** How often it has fired, or would have fired while watching. */
  findings: number;
};

/** Every bot an admin may see: retired ones are gone from the list, not from the history. */
export async function adminListBots(): Promise<AdminBot[]> {
  const rows = await db
    .select()
    .from(bot)
    .where(isNull(bot.retiredAt))
    .orderBy(asc(bot.trigger), asc(bot.createdAt));

  return Promise.all(rows.map((row) => hydrate(row)));
}

export async function adminGetBot(id: string): Promise<AdminBot | null> {
  const [row] = await db
    .select()
    .from(bot)
    .where(and(eq(bot.id, id), isNull(bot.retiredAt)))
    .limit(1);

  return row ? hydrate(row) : null;
}

/**
 * What a watching bot would have done. The admin reads this before trusting it with the
 * forum — see ADR 0009 on why nothing else stands between a wrong pattern and everyone.
 */
export async function adminBotFindings(id: string, limit = 50) {
  return db
    .select({
      id: report.id,
      state: report.state,
      targetType: report.targetType,
      targetId: report.targetId,
      createdAt: report.createdAt
    })
    .from(report)
    .where(eq(report.botId, id))
    .orderBy(desc(report.createdAt))
    .limit(limit);
}

export async function createBot(
  viewer: Viewer,
  draft: BotDraft
): Promise<WriteResult<{ id: string }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") return { ok: false, error: err("botsAreAdminOnly") };

  const invalid = validate(draft);
  if (invalid) return { ok: false, error: invalid };

  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(bot)
      .values({
        name: draft.name.trim(),
        explanation: draft.explanation?.trim() || null,
        trigger: draft.trigger,
        mode: draft.mode,
        createdById: actor.id
      })
      .returning({ id: bot.id });

    await writeRules(tx, row.id, draft);
    await audit(tx, {
      actorId: actor.id,
      action: "bot.create",
      targetType: "bot",
      targetId: row.id,
      metadata: { name: draft.name, trigger: draft.trigger, mode: draft.mode }
    });

    return row.id;
  });

  invalidateBots();
  return { ok: true, value: { id } };
}

export async function updateBot(
  viewer: Viewer,
  id: string,
  draft: BotDraft
): Promise<WriteResult<{ id: string }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") return { ok: false, error: err("botsAreAdminOnly") };

  const existing = await adminGetBot(id);
  if (!existing) return { ok: false, error: err("botNotFound") };

  const invalid = validate(draft);
  if (invalid) return { ok: false, error: invalid };

  await db.transaction(async (tx) => {
    await tx
      .update(bot)
      .set({
        name: draft.name.trim(),
        explanation: draft.explanation?.trim() || null,
        trigger: draft.trigger,
        mode: draft.mode,
        updatedAt: new Date()
      })
      .where(eq(bot.id, id));

    // Rules are replaced rather than reconciled: a bot is small, and a diff over conditions
    // whose identity is only their position would be more code than it is worth.
    await tx.delete(botCondition).where(eq(botCondition.botId, id));
    await tx.delete(botAction).where(eq(botAction.botId, id));
    await writeRules(tx, id, draft);

    await audit(tx, {
      actorId: actor.id,
      action: "bot.update",
      targetType: "bot",
      targetId: id,
      metadata: {
        before: { mode: existing.mode, trigger: existing.trigger },
        after: { mode: draft.mode, trigger: draft.trigger }
      }
    });
  });

  invalidateBots();
  return { ok: true, value: { id } };
}

/** Switching one on or off is the one change a moderator's day may depend on, so it stands alone. */
export async function setBotMode(
  viewer: Viewer,
  id: string,
  mode: Mode
): Promise<WriteResult<{ id: string }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") return { ok: false, error: err("botsAreAdminOnly") };

  const [existing] = await db
    .select({ mode: bot.mode })
    .from(bot)
    .where(and(eq(bot.id, id), isNull(bot.retiredAt)))
    .limit(1);

  if (!existing) return { ok: false, error: err("botNotFound") };

  await db.transaction(async (tx) => {
    await tx.update(bot).set({ mode, updatedAt: new Date() }).where(eq(bot.id, id));
    await audit(tx, {
      actorId: actor.id,
      action: "bot.mode",
      targetType: "bot",
      targetId: id,
      metadata: { from: existing.mode, to: mode }
    });
  });

  invalidateBots();
  return { ok: true, value: { id } };
}

/**
 * Retirement, not deletion. The bot leaves the list and stops firing, and its name stays
 * readable in every report and audit entry it left behind — see ADR 0008.
 */
export async function retireBot(viewer: Viewer, id: string): Promise<WriteResult<{ id: string }>> {
  const actor = viewer.user;
  if (!actor || viewer.role !== "admin") return { ok: false, error: err("botsAreAdminOnly") };

  const [existing] = await db
    .select({ name: bot.name })
    .from(bot)
    .where(and(eq(bot.id, id), isNull(bot.retiredAt)))
    .limit(1);

  if (!existing) return { ok: false, error: err("botNotFound") };

  await db.transaction(async (tx) => {
    await tx.update(bot).set({ retiredAt: new Date() }).where(eq(bot.id, id));
    await audit(tx, {
      actorId: actor.id,
      action: "bot.retire",
      targetType: "bot",
      targetId: id,
      metadata: { name: existing.name }
    });
  });

  invalidateBots();
  return { ok: true, value: { id } };
}

/**
 * What the builder must not let through. A bot that cannot fire is worse than no bot: it looks
 * configured and does nothing, and nobody finds out until the day it was needed.
 */
function validate(draft: BotDraft) {
  if (draft.name.trim().length < 2) return err("botNameTooShort");
  if (!draft.conditions.length) return err("botNeedsCondition");
  if (!draft.actions.length) return err("botNeedsAction");

  for (const condition of draft.conditions) {
    if (!BOT_CONDITIONS.includes(condition.kind)) return err("invalidData");
    if (!CONDITION_TRIGGERS[condition.kind].includes(draft.trigger)) {
      return err("botConditionWrongTrigger");
    }

    switch (CONDITION_SHAPE[condition.kind]) {
      case "number":
        if (condition.numberValue === null || condition.numberValue === undefined) {
          return err("botConditionNeedsNumber");
        }
        break;
      case "flag":
        if (condition.flagValue === null || condition.flagValue === undefined) {
          return err("botConditionNeedsFlag");
        }
        break;
      case "words":
      case "pattern":
      case "roles":
      case "reasons":
        if (!condition.textValues?.filter((value) => value.trim()).length) {
          return err("botConditionNeedsValues");
        }
        break;
      case "categories":
        if (!condition.categoryIds?.length) return err("botConditionNeedsValues");
        break;
      case "tags":
        if (!condition.tagIds?.length) return err("botConditionNeedsValues");
        break;
    }
  }

  for (const action of draft.actions) {
    if (!BOT_ACTIONS.includes(action.kind)) return err("invalidData");
    if (!ACTIONS_FOR_TRIGGER[draft.trigger].includes(action.kind)) {
      return err("botActionWrongTrigger");
    }
    if (ACTION_SHAPE[action.kind] === "category" && !action.targetCategoryId) {
      return err("botConditionNeedsValues");
    }
  }

  // Two verdicts on one bot would ask the forum to publish and refuse the same post.
  const verdicts = draft.actions.filter((action) => action.kind.startsWith("verdict."));
  if (verdicts.length > 1) return err("botOneVerdict");

  return null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function writeRules(tx: Tx, botId: string, draft: BotDraft): Promise<void> {
  for (const [position, condition] of draft.conditions.entries()) {
    const [row] = await tx
      .insert(botCondition)
      .values({
        botId,
        kind: condition.kind,
        numberValue: condition.numberValue ?? null,
        flagValue: condition.flagValue ?? null,
        textValues: condition.textValues?.map((value) => value.trim()).filter(Boolean) ?? null,
        position
      })
      .returning({ id: botCondition.id });

    if (condition.categoryIds?.length) {
      await tx
        .insert(botConditionCategory)
        .values(condition.categoryIds.map((categoryId) => ({ conditionId: row.id, categoryId })));
    }

    if (condition.tagIds?.length) {
      await tx
        .insert(botConditionTag)
        .values(condition.tagIds.map((tagId) => ({ conditionId: row.id, tagId })));
    }
  }

  if (draft.actions.length) {
    await tx.insert(botAction).values(
      draft.actions.map((action, position) => ({
        botId,
        kind: action.kind,
        reason: action.reason ?? null,
        targetCategoryId: action.targetCategoryId ?? null,
        note: action.note?.trim() || null,
        position
      }))
    );
  }
}

type BotRow = typeof bot.$inferSelect;

async function hydrate(row: BotRow): Promise<AdminBot> {
  const [conditions, actions, findings] = await Promise.all([
    db
      .select()
      .from(botCondition)
      .where(eq(botCondition.botId, row.id))
      .orderBy(asc(botCondition.position)),
    db.select().from(botAction).where(eq(botAction.botId, row.id)).orderBy(asc(botAction.position)),
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(report)
      .where(eq(report.botId, row.id))
  ]);

  const links = conditions.length
    ? await Promise.all([db.select().from(botConditionCategory), db.select().from(botConditionTag)])
    : [[], []];

  return {
    id: row.id,
    name: row.name,
    explanation: row.explanation,
    explanationKey: row.explanationKey,
    trigger: row.trigger,
    mode: row.mode,
    isPreinstalled: row.isPreinstalled,
    conditions: conditions.map((condition) => ({
      id: condition.id,
      kind: condition.kind,
      numberValue: condition.numberValue,
      flagValue: condition.flagValue,
      textValues: condition.textValues,
      categoryIds: links[0]
        .filter((link) => link.conditionId === condition.id)
        .map((link) => link.categoryId),
      tagIds: links[1].filter((link) => link.conditionId === condition.id).map((link) => link.tagId)
    })),
    actions: actions.map((action) => ({
      kind: action.kind,
      reason: action.reason,
      targetCategoryId: action.targetCategoryId,
      note: action.note
    })),
    findings: findings[0]?.value ?? 0
  };
}
