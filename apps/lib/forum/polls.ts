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

export type PollDraft = {
  question: string;
  options: string[];
  maxChoices?: number;
  isAnonymous?: boolean;
  /** Через сколько дней голосование закроется. Пусто — бессрочно. */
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
    /** Доля от числа проголосовавших, а не от числа голосов. */
    share: number;
    /** Пусто у анонимного опроса. */
    voters: { username: string; name: string }[];
  }[];
  /** Что выбрал смотрящий. Пусто, если не голосовал. */
  myChoices: string[];
  canVote: boolean;
  canClose: boolean;
};

/** Нормализация вариантов: без пустых, без повторов, не длиннее ста символов. */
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

export function validatePoll(draft: PollDraft): string | null {
  if (draft.question.trim().length < 3) return "Слишком короткий вопрос";

  const options = normalizeOptions(draft.options);
  if (options.length < MIN_POLL_OPTIONS) return "Нужно хотя бы два разных варианта";

  const maxChoices = draft.maxChoices ?? 1;
  if (maxChoices < 1 || maxChoices > options.length) {
    return "Сколько вариантов можно выбрать — от одного до их числа";
  }

  return null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Опрос заводится вместе с темой и живёт ровно столько же: уникальный индекс по
 * теме гарантирует, что второго опроса в ней не появится.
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
 * Опрос темы вместе с результатами. Счётчики видны всем и всегда — намеренно:
 * скрывать их до голосования значит хранить два разных представления одного и
 * того же, а `isAnonymous` прячет не числа, а имена проголосовавших.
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

  // Имена показываем только у открытого опроса: у анонимного их нет по замыслу.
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
 * Голос. Заменяет предыдущий выбор целиком, поэтому передумать можно до
 * закрытия — и это одна операция, а не «снять» плюс «поставить».
 */
export async function vote(
  viewer: Viewer,
  input: { pollId: string; optionIds: string[] }
): Promise<WriteResult<{ voted: boolean }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: "Требуется вход" };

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

  if (!row) return { ok: false, error: "Опрос не найден" };
  if (row.closesAt && row.closesAt.getTime() <= Date.now()) {
    return { ok: false, error: "Голосование уже закрыто" };
  }

  const [categoryRow] = await db
    .select()
    .from(category)
    .where(eq(category.id, row.categoryId))
    .limit(1);

  if (!categoryRow || !canReply(viewer, categoryRow, { isLocked: row.isLocked })) {
    return { ok: false, error: "Здесь вам нельзя голосовать" };
  }

  const chosen = [...new Set(input.optionIds)];
  if (chosen.length > row.maxChoices) {
    return { ok: false, error: `Можно выбрать не больше ${row.maxChoices}` };
  }

  // Варианты обязаны принадлежать этому опросу: иначе чужой идентификатор
  // позволил бы накрутить счётчик в другом голосовании.
  const valid = chosen.length
    ? await db
        .select({ id: pollOption.id })
        .from(pollOption)
        .where(and(eq(pollOption.pollId, row.id), inArray(pollOption.id, chosen)))
    : [];

  if (valid.length !== chosen.length) {
    return { ok: false, error: "Такого варианта в этом опросе нет" };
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

    // votesCount опроса — число проголосовавших, а не поданных голосов:
    // при нескольких вариантах на человека второе всегда больше первого.
    await tx
      .update(poll)
      .set({
        votesCount: sql`(select count(distinct ${pollVote.userId})::int from ${pollVote} where ${pollVote.pollId} = ${row.id})`
      })
      .where(eq(poll.id, row.id));
  });

  return { ok: true, value: { voted: chosen.length > 0 } };
}

/** Досрочное закрытие — автором темы или модератором. */
export async function closePoll(
  viewer: Viewer,
  pollId: string
): Promise<WriteResult<{ closedAt: Date }>> {
  const me = viewer.user;
  if (!me) return { ok: false, error: "Требуется вход" };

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

  if (!row) return { ok: false, error: "Опрос не найден" };

  const allowed = row.topicAuthorId === me.id || isModeratorOf(viewer, row.categoryId);
  if (!allowed) {
    return { ok: false, error: "Закрыть опрос может автор темы или модератор" };
  }

  if (row.closesAt && row.closesAt.getTime() <= Date.now()) {
    return { ok: false, error: "Голосование уже закрыто" };
  }

  const closedAt = new Date();
  await db.update(poll).set({ closesAt: closedAt }).where(eq(poll.id, pollId));

  return { ok: true, value: { closedAt } };
}
