"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { setBookmarkNote } from "@/lib/forum/bookmarks";
import {
  markSolution,
  toggleBookmark,
  toggleReaction,
  toggleSubscription
} from "@/lib/forum/interactions";
import { getViewer } from "@/lib/permissions";
import { err } from "@/lib/errors";

const REACTIONS = ["like", "heart", "laugh", "tada", "confused", "eyes"] as const;

const reactionSchema = z.object({
  postId: z.string().uuid(),
  kind: z.enum(REACTIONS),
  topicSlug: z.string()
});

export async function toggleReactionAction(input: unknown) {
  const parsed = reactionSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: err("invalidData") };

  const viewer = await getViewer();
  const result = await toggleReaction(viewer, parsed.data);
  if (!result.ok) return { ok: false as const, error: result.error };

  revalidatePath(`/t/${parsed.data.topicSlug}`);
  return { ok: true as const, ...result.value };
}

const subscriptionSchema = z.object({
  targetType: z.enum(["topic", "category", "tag"]),
  targetId: z.string().uuid(),
  path: z.string().optional()
});

export async function toggleSubscriptionAction(input: unknown) {
  const parsed = subscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: err("invalidData") };

  const viewer = await getViewer();
  const result = await toggleSubscription(viewer, parsed.data);
  if (!result.ok) return { ok: false as const, error: result.error };

  if (parsed.data.path) revalidatePath(parsed.data.path);
  return { ok: true as const, subscribed: result.value.subscribed };
}

const bookmarkSchema = z.object({ postId: z.string().uuid(), path: z.string().optional() });

export async function toggleBookmarkAction(input: unknown) {
  const parsed = bookmarkSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: err("invalidData") };

  const viewer = await getViewer();
  const result = await toggleBookmark(viewer, parsed.data);
  if (!result.ok) return { ok: false as const, error: result.error };

  if (parsed.data.path) revalidatePath(parsed.data.path);
  return { ok: true as const, bookmarked: result.value.bookmarked };
}

const noteSchema = z.object({
  postId: z.string().uuid(),
  note: z.string().max(300)
});

export async function setBookmarkNoteAction(input: unknown) {
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: err("noteTooLong") };

  const viewer = await getViewer();
  const result = await setBookmarkNote(viewer, parsed.data);
  if (!result.ok) return { ok: false as const, error: result.error };

  revalidatePath("/bookmarks");
  return { ok: true as const, note: result.value.note };
}

const solutionSchema = z.object({ postId: z.string().uuid(), topicSlug: z.string() });

export async function markSolutionAction(input: unknown) {
  const parsed = solutionSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: err("invalidData") };

  const viewer = await getViewer();
  const result = await markSolution(viewer, parsed.data);
  if (!result.ok) return { ok: false as const, error: result.error };

  revalidatePath(`/t/${parsed.data.topicSlug}`);
  return { ok: true as const, solved: result.value.solved };
}
