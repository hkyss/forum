"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clearDuplicate, markDuplicate, mergeTopics, splitTopic } from "@/lib/moderation/topics";
import { getViewer } from "@/lib/permissions";
import { err, type ForumError } from "@/lib/errors";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: ForumError };

const mergeSchema = z.object({
  sourceId: z.string().uuid(),
  targetSlug: z.string().min(1),
  reason: z.string().max(200).optional()
});

export async function mergeTopicsAction(
  input: unknown
): Promise<Result<{ targetSlug: string; moved: number }>> {
  const parsed = mergeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const viewer = await getViewer();

  // A moderator names the destination topic by address — they do not remember identifiers.
  const { getTopicBySlug } = await import("@/lib/forum/queries");
  const target = await getTopicBySlug(viewer, parsed.data.targetSlug.trim());
  if (!target) return { ok: false, error: err("destinationTopicNotFound") };

  const result = await mergeTopics(viewer, {
    sourceId: parsed.data.sourceId,
    targetId: target.id,
    reason: parsed.data.reason
  });

  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/t/${result.value.targetSlug}`);
  revalidatePath("/", "layout");
  return { ok: true, targetSlug: result.value.targetSlug, moved: result.value.moved };
}

const splitSchema = z.object({
  sourceId: z.string().uuid(),
  postIds: z.array(z.string().uuid()).min(1).max(500),
  title: z.string().min(3).max(180),
  categorySlug: z.string().optional(),
  reason: z.string().max(200).optional()
});

export async function splitTopicAction(
  input: unknown
): Promise<Result<{ slug: string; moved: number }>> {
  const parsed = splitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await splitTopic(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/", "layout");
  return { ok: true, slug: result.value.slug, moved: result.value.moved };
}

const duplicateSchema = z.object({
  topicId: z.string().uuid(),
  originalSlug: z.string().min(1),
  reason: z.string().max(200).optional()
});

export async function markDuplicateAction(
  input: unknown
): Promise<Result<{ originalSlug: string }>> {
  const parsed = duplicateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const viewer = await getViewer();

  // The original is named by address, the same way a merge destination is: a moderator has the
  // link in front of them, never the identifier.
  const { getTopicBySlug } = await import("@/lib/forum/queries");
  const original = await getTopicBySlug(viewer, parsed.data.originalSlug.trim());
  if (!original) return { ok: false, error: err("originalTopicNotFound") };

  const result = await markDuplicate(viewer, {
    topicId: parsed.data.topicId,
    originalId: original.id,
    reason: parsed.data.reason
  });

  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/", "layout");
  return { ok: true, originalSlug: result.value.originalSlug };
}

export async function clearDuplicateAction(input: unknown): Promise<Result> {
  const parsed = z.object({ topicId: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await clearDuplicate(await getViewer(), parsed.data.topicId);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/", "layout");
  return { ok: true };
}
