import { db } from "../db";
import { report } from "../db/schema";
import { err, isForumErrorKey, type ForumError } from "../errors";
import type { ReportTargetType } from "../moderation/labels";
import { botMatches } from "./conditions";
import { botsFor } from "./load";
import type { BotSubject, BotVerdict, LoadedBot } from "./types";

const SEVERITY: Record<BotVerdict, number> = { allow: 0, review: 1, refuse: 2 };

export type BotMatch = { bot: LoadedBot; observing: boolean };

export type BotRun = {
  verdict: BotVerdict;
  /** What the author is told. Set only when the verdict is a refusal. */
  error: ForumError | null;
  /** Every bot whose conditions held, acting and watching alike. */
  matches: BotMatch[];
};

export const NOTHING_MATCHED: BotRun = { verdict: "allow", error: null, matches: [] };

/**
 * Runs every bot listening for this trigger.
 *
 * There is no order: all of them are evaluated, and their verdicts collapse into the strictest
 * one asked for. A watching bot is recorded as a match and its verdict is discarded — that is
 * the whole of what watching means.
 */
export async function runBots(subject: BotSubject, now: Date = new Date()): Promise<BotRun> {
  return resolveRun(await botsFor(subject.trigger), subject, now);
}

/**
 * The decision itself, with the loading taken away: a set of bots and a subject in, a run out.
 * Everything that makes a run hard to reason about — the order that does not matter, the
 * collapse, watching — is here and is a function of its arguments.
 */
export function resolveRun(
  candidates: LoadedBot[],
  subject: BotSubject,
  now: Date = new Date()
): BotRun {
  const matches: BotMatch[] = [];

  let verdict: BotVerdict = "allow";
  let refusing: LoadedBot | null = null;

  for (const candidate of candidates) {
    if (!botMatches(candidate, subject, now)) continue;

    const observing = candidate.mode === "observing";
    matches.push({ bot: candidate, observing });
    if (observing) continue;

    const asked = verdictOf(candidate);
    if (SEVERITY[asked] <= SEVERITY[verdict]) continue;

    verdict = asked;
    // When two bots refuse, the author hears one of them. Which one is not part of the model:
    // bots have no order, and a refusal is a refusal.
    if (asked === "refuse") refusing = candidate;
  }

  return {
    verdict,
    error: verdict === "refuse" ? refusalOf(refusing) : null,
    matches
  };
}

/**
 * Writes down what the bots found, once the thing they found it on exists.
 *
 * This is deliberately a second step. Under the saving trigger a refused post is never written,
 * so there is nothing for a report to point at — and a finding about a post that does not exist
 * would be a dangling row. A refusal therefore leaves no report, only the refusal itself.
 */
export async function recordBotFindings(
  matches: BotMatch[],
  target: { type: ReportTargetType; id: string }
): Promise<void> {
  const rows = matches.flatMap(({ bot, observing }) => {
    const raise = bot.actions.find((action) => action.kind === "report.raise");

    // A watching bot always leaves a trace — that trace is the point of watching. An acting one
    // leaves a report only when it was told to raise one.
    if (!observing && !raise) return [];

    return [
      {
        botId: bot.id,
        targetType: target.type,
        targetId: target.id,
        reason: raise?.reason ?? ("other" as const),
        details: raise?.note ?? null,
        state: observing ? ("observed" as const) : ("open" as const)
      }
    ];
  });

  if (rows.length) await db.insert(report).values(rows);
}

function verdictOf(bot: LoadedBot): BotVerdict {
  if (bot.actions.some((action) => action.kind === "verdict.refuse")) return "refuse";
  if (bot.actions.some((action) => action.kind === "verdict.review")) return "review";
  return "allow";
}

/**
 * An admin's own words win; a pre-installed bot falls back to the catalogue key it shipped
 * with, so it refuses in the reader's language the way the check it replaced used to.
 */
function refusalOf(bot: LoadedBot | null): ForumError {
  const written = bot?.explanation?.trim();
  if (written) return err("botRefusedWithReason", { reason: written });
  if (bot?.explanationKey && isForumErrorKey(bot.explanationKey)) return err(bot.explanationKey);
  return err("botRefused");
}
