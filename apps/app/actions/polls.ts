"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { closePoll, vote } from "@/lib/forum/polls";
import { getViewer } from "@/lib/permissions";
import { err, type ForumError } from "@/lib/errors";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: ForumError };

const voteSchema = z.object({
  pollId: z.string().uuid(),
  optionIds: z.array(z.string().uuid()).max(20),
  topicSlug: z.string()
});

export async function voteAction(input: unknown): Promise<Result<{ voted: boolean }>> {
  const parsed = voteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await vote(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/t/${parsed.data.topicSlug}`);
  return { ok: true, voted: result.value.voted };
}

const closeSchema = z.object({
  pollId: z.string().uuid(),
  topicSlug: z.string()
});

export async function closePollAction(input: unknown): Promise<Result> {
  const parsed = closeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await closePoll(await getViewer(), parsed.data.pollId);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/t/${parsed.data.topicSlug}`);
  return { ok: true };
}
