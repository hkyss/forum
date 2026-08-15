/**
 * The bot engine: rules the forum runs on itself. What a bot is and why it is not an agent is
 * in ADR 0008; the vocabulary it is assembled from is catalogued in docs/architecture/bots.md.
 */
export { botMatches, conditionHolds } from "./conditions";
export { botsFor, invalidateBots } from "./load";
export {
  NOTHING_MATCHED,
  recordBotFindings,
  resolveRun,
  runBots,
  type BotMatch,
  type BotRun
} from "./run";
export { postSavingSubject } from "./subject";
export type { BotSubject, BotVerdict, LoadedBot, PostSavingSubject } from "./types";
