import { factsOf, type BotSubject, type LoadedBot, type LoadedCondition } from "./types";

/**
 * Whether a condition holds against the subject. Pure: it reads the value it is given and
 * nothing else, so the whole vocabulary can be exercised without a database.
 *
 * A condition that cannot be answered under this trigger — a report condition on a post being
 * saved, or a word condition on a report against a member — does not hold. It never throws and
 * never guesses: an unanswerable question is a no, and since every condition of a bot must
 * hold, the bot simply stays quiet.
 */
export function conditionHolds(
  condition: LoadedCondition,
  subject: BotSubject,
  now: Date = new Date()
): boolean {
  const words = condition.textValues ?? [];
  const threshold = condition.numberValue;

  if (condition.kind === "report.reasonIn") {
    return subject.trigger === "report_filed" && words.includes(subject.report.reason);
  }

  if (condition.kind === "report.countAbove") {
    return (
      subject.trigger === "report_filed" &&
      threshold !== null &&
      subject.report.openCount > threshold
    );
  }

  const post = factsOf(subject);
  if (!post) return false;

  switch (condition.kind) {
    case "content.words":
      return containsAny(post.body, words);
    case "content.regex":
      return words.length > 0 && matches(words[0], post.body);
    case "content.shorterThan":
      return threshold !== null && post.body.trim().length < threshold;
    case "content.longerThan":
      return threshold !== null && post.body.length > threshold;
    case "content.moreLinksThan":
      return threshold !== null && countLinks(post.body) > threshold;
    case "content.moreAttachmentsThan":
      return threshold !== null && post.attachmentCount > threshold;

    case "title.words":
      return post.title !== null && containsAny(post.title, words);
    case "title.shorterThan":
      return post.title !== null && threshold !== null && post.title.trim().length < threshold;
    case "title.longerThan":
      return post.title !== null && threshold !== null && post.title.length > threshold;

    case "author.roleIn":
      return words.includes(post.author.role);
    case "author.trusted":
      return condition.flagValue !== null && post.author.isTrusted === condition.flagValue;
    case "author.reputationBelow":
      return threshold !== null && post.author.reputation < threshold;
    case "author.postsBelow":
      return threshold !== null && post.author.postsCount < threshold;
    case "author.newerThanDays":
      return (
        threshold !== null && now.getTime() - post.author.createdAt.getTime() < threshold * 86_400_000
      );

    case "placement.categoryIn":
      return condition.categoryIds.includes(post.categoryId);
    case "placement.tagIn":
      return condition.tagIds.some((id) => post.tagIds.includes(id));
    /*
     * These two read their flag rather than asserting a bare yes: "this is an edit" and "this
     * is not an edit" are both worth expressing, and they are the only place the vocabulary
     * needs a negation. An absent flag means yes, which is how they read in the admin panel.
     */
    case "placement.isFirstPost":
      return post.isFirstPost === (condition.flagValue ?? true);
    case "placement.isEdit":
      return post.isEdit === (condition.flagValue ?? true);

    case "rate.attemptsAbove":
      return threshold !== null && post.attemptsInWindow > threshold;
  }
}

/**
 * Whether every condition of a bot holds.
 *
 * A bot with no conditions matches nothing. Read as a set, "all of none" is true and the bot
 * would act on everything that passes by — which is never what a half-configured bot is meant
 * to do. The same reasoning covers an empty word list: membership of an empty set is a no.
 */
export function botMatches(bot: LoadedBot, subject: BotSubject, now: Date = new Date()): boolean {
  if (bot.conditions.length === 0) return false;
  return bot.conditions.every((condition) => conditionHolds(condition, subject, now));
}

function containsAny(haystack: string, needles: string[]): boolean {
  if (needles.length === 0) return false;
  const lowered = haystack.toLowerCase();
  return needles.some((needle) => needle.length > 0 && lowered.includes(needle.toLowerCase()));
}

const LINK_PATTERN = /https?:\/\/|www\./gi;

function countLinks(body: string): number {
  return body.match(LINK_PATTERN)?.length ?? 0;
}

/** The pattern comes from an admin, so a malformed one must not bring the forum down. */
function matches(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern, "iu").test(value);
  } catch {
    return false;
  }
}
