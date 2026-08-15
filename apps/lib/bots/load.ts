import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { db } from "../db";
import {
  bot,
  botAction,
  botCondition,
  botConditionCategory,
  botConditionTag,
  type botTriggerEnum
} from "../db/schema";
import type { LoadedAction, LoadedBot, LoadedCondition } from "./types";

type Trigger = (typeof botTriggerEnum.enumValues)[number];

type Cache = { value: Map<Trigger, LoadedBot[]>; readAt: number };
const globalForBots = globalThis as unknown as { __forumBots?: Cache };

/**
 * Bots are read on every published post and changed a few times a year, so they are held in
 * memory the way settings are. Anything that edits a bot clears this.
 */
const CACHE_TTL_MS = 60_000;

/**
 * Every bot that could fire under a trigger: not retired, not off. A bot that is off is not
 * loaded at all — the engine never sees it and cannot mistake it for a silent one.
 */
export async function botsFor(trigger: Trigger): Promise<LoadedBot[]> {
  const cached = globalForBots.__forumBots;
  const fresh = cached && Date.now() - cached.readAt < CACHE_TTL_MS ? cached : undefined;
  const hit = fresh?.value.get(trigger);
  if (hit) return hit;

  const rows = await db
    .select({
      id: bot.id,
      name: bot.name,
      mode: bot.mode,
      explanation: bot.explanation,
      explanationKey: bot.explanationKey
    })
    .from(bot)
    .where(and(eq(bot.trigger, trigger), ne(bot.mode, "off"), isNull(bot.retiredAt)));

  const loaded = rows.length ? await withRules(rows) : [];

  const table = fresh?.value ?? new Map<Trigger, LoadedBot[]>();
  table.set(trigger, loaded);
  globalForBots.__forumBots = { value: table, readAt: fresh?.readAt ?? Date.now() };

  return loaded;
}

export function invalidateBots(): void {
  globalForBots.__forumBots = undefined;
}

type BotRow = {
  id: string;
  name: string;
  mode: "off" | "observing" | "active";
  explanation: string | null;
  explanationKey: string | null;
};

async function withRules(rows: BotRow[]): Promise<LoadedBot[]> {
  const ids = rows.map((row) => row.id);

  const [conditions, actions] = await Promise.all([
    db.select().from(botCondition).where(inArray(botCondition.botId, ids)),
    db.select().from(botAction).where(inArray(botAction.botId, ids))
  ]);

  const conditionIds = conditions.map((row) => row.id);
  const [categories, tags] = conditionIds.length
    ? await Promise.all([
        db
          .select()
          .from(botConditionCategory)
          .where(inArray(botConditionCategory.conditionId, conditionIds)),
        db.select().from(botConditionTag).where(inArray(botConditionTag.conditionId, conditionIds))
      ])
    : [[], []];

  const categoriesOf = groupBy(categories, (row) => row.conditionId, (row) => row.categoryId);
  const tagsOf = groupBy(tags, (row) => row.conditionId, (row) => row.tagId);

  const conditionsOf = new Map<string, LoadedCondition[]>();
  for (const row of conditions) {
    const list = conditionsOf.get(row.botId) ?? [];
    list.push({
      kind: row.kind,
      numberValue: row.numberValue,
      flagValue: row.flagValue,
      textValues: row.textValues,
      categoryIds: categoriesOf.get(row.id) ?? [],
      tagIds: tagsOf.get(row.id) ?? []
    });
    conditionsOf.set(row.botId, list);
  }

  const actionsOf = new Map<string, LoadedAction[]>();
  for (const row of actions) {
    const list = actionsOf.get(row.botId) ?? [];
    list.push({
      kind: row.kind,
      reason: row.reason,
      targetCategoryId: row.targetCategoryId,
      note: row.note
    });
    actionsOf.set(row.botId, list);
  }

  return rows
    .filter((row) => row.mode !== "off")
    .map((row) => ({
      id: row.id,
      name: row.name,
      mode: row.mode as "observing" | "active",
      explanation: row.explanation,
      explanationKey: row.explanationKey,
      conditions: conditionsOf.get(row.id) ?? [],
      actions: actionsOf.get(row.id) ?? []
    }));
}

function groupBy<T, K, V>(rows: T[], key: (row: T) => K, value: (row: T) => V): Map<K, V[]> {
  const table = new Map<K, V[]>();
  for (const row of rows) {
    const list = table.get(key(row)) ?? [];
    list.push(value(row));
    table.set(key(row), list);
  }
  return table;
}
