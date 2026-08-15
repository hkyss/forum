import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { category, poll, pollOption, pollVote, topic, user } from "../db/schema";
import { canReply, isModeratorOf, type Viewer } from "../permissions";
import type { WriteResult } from "./write";

import {
  MAX_POLL_OPTION_LENGTH,
  MAX_POLL_OPTIONS,
  MAX_POLL_QUESTION,
  MIN_POLL_OPTIONS
} from "./poll-limits";
import { err, type ForumError } from "../errors";

export type PollDraft = {
  question: string;
  options: string[];
  maxChoices?: number;
  isAnonymous?: boolean;
  /** In how many days the vote closes. Empty means open-ended. */
  daysOpen?: number | null;
};

export type PollView = {
  id: string;
  question: string;
  maxChoices: number;
  isAnonymous: boolean;
  closesAt: Date | null;
  isClosed: boolean;
  votesCount: number;
  options: {
    id: string;
    text: string;
    votesCount: number;
    /** A share of the people who voted, not of the votes cast. */
    share: number;
    /** Empty for an anonymous poll. */
    voters: { username: string; name: string }[];
  }[];
  /** What the viewer chose. Empty if they have not voted. */
  myChoices: string[];
  canVote: boolean;
  canClose: boolean;
};

/** Normalising options: no empties, no repeats, no longer than a hundred characters. */
function normalizeOptions(options: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of options) {
    const text = raw.trim().slice(0, MAX_POLL_OPTION_LENGTH);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= MAX_POLL_OPTIONS) break;
  }

  return result;
}

export function validatePoll(draft: PollDraft): ForumError | null {
  if (draft.question.trim().length < 3) return err("pollQuestionTooShort");

  const options = normalizeOptions(draft.options);
  if (options.length < MIN_POLL_OPTIONS) return err("pollNeedsTwoOptions");

  const maxChoices = draft.maxChoices ?? 1;
  if (maxChoices < 1 || maxChoices > options.length) {
    return err("pollMaxChoicesRange");
  }

  return null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A poll is created together with its topic and lives exactly as long: a unique index on the
 * topic guarantees a second poll never appears in it.
 */
export async function attachPoll(tx: Tx, topicId: string, draft: PollDraft): Promise<void> {
  const options = normalizeOptions(draft.options);

  const [row] = await tx
    .insert(poll)
    .values({
      topicId,
      question: draft.question.trim().slice(0, MAX_POLL_QUESTION),
      maxChoices: Math.min(draft.maxChoices ?? 1, options.length),
      isAnonymous: draft.isAnonymous ?? false,
      closesAt:
        draft.daysOpen && draft.daysOpen > 0
          ? new Date(Date.now() + draft.daysOpen * 86_400_000)
          : null
    })
    .returning({ id: poll.id });

  await tx.insert(pollOption).values(
    options.map((text, index) => ({
      pollId: row.id,
      text,
      position: index
    }))
  );
}

/**
 * A topic's poll together with its results. The counts are visible to everyone, always, and
 * deliberately so: hiding them until you vote would mean keeping two different views of the
 * same thing, and `isAnonymous` hides the voters' names, not the numbers.
 */
export async function getPoll(viewer: Viewer, topicId: string): Promise<PollView | null> {
  const [row] = await db
    .select({
      id: poll.id,
      question: poll.question,
      maxChoices: poll.maxChoices,
      isAnonymous: poll.isAnonymous,
      closesAt: poll.closesAt,
      votesCount: poll.votesCount,
      topicAuthorId: topic.authorId,
      topicIsLocked: topic.isLocked,
      categoryId: topic.categoryId
    })
    .from(poll)
    .innerJoin(topic, eq(topic.id, poll.topicId))
    .where(eq(poll.topicId, topicId))
    .limit(1);

  if (!row) return null;

  const options = await db
    .select({
      id: pollOption.id,
      text: pollOption.text,
      votesCount: pollOption.votesCount
    })
    .from(pollOption)
    .where(eq(pollOption.pollId, row.id))
    .orderBy(asc(pollOption.position));

  const myVotes = viewer.user
    ? await db
        .select({ optionId: pollVote.optionId })
        .from(pollVote)
        .where(and(eq(pollVote.pollId, row.id), eq(pollVote.userId, viewer.user.id)))
    : [];

  // Names are shown only for an open poll: an anonymous one has none by design.
  const voters = row.isAnonymous
    ? []
    : await db
        .select({
          optionId: pollVote.optionId,
          username: user.username,
          name: user.name
        })
        .from(pollVote)
        .innerJoin(user, eq(user.id, pollVote.userId))
        .where(eq(pollVote.pollId, row.id))
        .limit(500);

  const votersByOption = new Map<string, { username: string; name: string }[]>();
  for (const voter of voters) {
    const list = votersByOption.get(voter.optionId) ?? [];
    list.push({ username: voter.username, name: voter.name });
    votersByOption.set(voter.optionId, list);
  }

  const isClosed = Boolean(row.closesAt && row.closesAt.getTime() <= Date.now());

  const [categoryRow] = await db
    .select()
    .from(category)
    .where(eq(category.id, row.categoryId))
    .limit(1);

  const mayParticipate = categoryRow
    ? canReply(viewer, categoryRow, { isLocked: row.topicIsLocked })
    : false;

  return {
    id: row.id,
    question: row.question,
    maxChoices: row.maxChoices,
    isAnonymous: row.isAnonymous,
    closesAt: row.closesAt,
    isClosed,
    votesCount: row.votesCount,
    options: options.map((option) => ({
      id: option.id,
      text: option.text,
      votesCount: option.votesCount,
      share: row.votesCount > 0 ? option.votesCount / row.votesCount : 0,
      voters: votersByOption.get(option.id) ?? []
    })),
    myChoices: myVotes.map((vote) => vote.optionId),
    canVote: !isClosed && mayParticipate,
    canClose:
      !isClosed &&
      Boolean(
        viewer.user &&
        (viewer.user.id === row.topicAuthorId || isModeratorOf(viewer, row.categoryId))
      )
  };
}

/**
 * A vote. It replaces the previous choice entirely, so anyone may change their mind until
 * closing — and that is one operation, not "withdraw" plus "cast".
 */
export async function vote(
  viewer: Viewer,
  input: { pollId: string; optionIds: string[] }
): Promise<WriteResult<{ voted: boolean }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: err("signInRequired") };

  const [row] = await db
    .select({
      id: poll.id,
      maxChoices: poll.maxChoices,
      closesAt: poll.closesAt,
      topicId: poll.topicId,
      isLocked: topic.isLocked,
      categoryId: topic.categoryId
    })
    .from(poll)
    .innerJoin(topic, eq(topic.id, poll.topicId))
    .where(eq(poll.id, input.pollId))
    .limit(1);

  if (!row) return { ok: false, error: err("pollNotFound") };
  if (row.closesAt && row.closesAt.getTime() <= Date.now()) {
    return { ok: false, error: err("pollClosed") };
  }

  const [categoryRow] = await db
    .select()
    .from(category)
    .where(eq(category.id, row.categoryId))
    .limit(1);

  if (!categoryRow || !canReply(viewer, categoryRow, { isLocked: row.isLocked })) {
    return { ok: false, error: err("cannotVoteHere") };
  }

  const chosen = [...new Set(input.optionIds)];
  if (chosen.length > row.maxChoices) {
    return { ok: false, error: err("tooManyChoices", { max: row.maxChoices }) };
  }

  // The options have to belong to this poll: otherwise somebody else's identifier would let
  // a counter in a different vote be inflated.
  const valid = chosen.length
    ? await db
        .select({ id: pollOption.id })
        .from(pollOption)
        .where(and(eq(pollOption.pollId, row.id), inArray(pollOption.id, chosen)))
    : [];

  if (valid.length !== chosen.length) {
    return { ok: false, error: err("optionNotInPoll") };
  }

  await db.transaction(async (tx) => {
    const previous = await tx
      .select({ optionId: pollVote.optionId })
      .from(pollVote)
      .where(and(eq(pollVote.pollId, row.id), eq(pollVote.userId, me.id)));

    if (previous.length) {
      await tx.delete(pollVote).where(and(eq(pollVote.pollId, row.id), eq(pollVote.userId, me.id)));

      await tx
        .update(pollOption)
        .set({ votesCount: sql`greatest(0, ${pollOption.votesCount} - 1)` })
        .where(
          inArray(
            pollOption.id,
            previous.map((item) => item.optionId)
          )
        );
    }

    if (chosen.length) {
      await tx
        .insert(pollVote)
        .values(chosen.map((optionId) => ({ pollId: row.id, optionId, userId: me.id })));

      await tx
        .update(pollOption)
        .set({ votesCount: sql`${pollOption.votesCount} + 1` })
        .where(inArray(pollOption.id, chosen));
    }

    // A poll's votesCount is the number of people who voted, not of votes cast: with several
    // options per person the second is always larger than the first.
    await tx
      .update(poll)
      .set({
        votesCount: sql`(select count(distinct ${pollVote.userId})::int from ${pollVote} where ${pollVote.pollId} = ${row.id})`
      })
      .where(eq(poll.id, row.id));
  });

  return { ok: true, value: { voted: chosen.length > 0 } };
}

/** Closing early — by the topic's author or by a moderator. */
export async function closePoll(
  viewer: Viewer,
  pollId: string
): Promise<WriteResult<{ closedAt: Date }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: err("signInRequired") };

  const [row] = await db
    .select({
      id: poll.id,
      closesAt: poll.closesAt,
      topicAuthorId: topic.authorId,
      categoryId: topic.categoryId
    })
    .from(poll)
    .innerJoin(topic, eq(topic.id, poll.topicId))
    .where(eq(poll.id, pollId))
    .limit(1);

  if (!row) return { ok: false, error: err("pollNotFound") };

  const allowed = row.topicAuthorId === me.id || isModeratorOf(viewer, row.categoryId);
  if (!allowed) {
    return { ok: false, error: err("pollClosedByAuthorOrModerator") };
  }

  if (row.closesAt && row.closesAt.getTime() <= Date.now()) {
    return { ok: false, error: err("pollClosed") };
  }

  const closedAt = new Date();
  await db.update(poll).set({ closesAt: closedAt }).where(eq(poll.id, pollId));

  return { ok: true, value: { closedAt } };
}
