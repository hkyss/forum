"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { mergeTopics, splitTopic } from "@/lib/moderation/topics";
import { getViewer } from "@/lib/permissions";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const mergeSchema = z.object({
  sourceId: z.string().uuid(),
  targetSlug: z.string().min(1),
  reason: z.string().max(200).optional()
});

export async function mergeTopicsAction(
  input: unknown
): Promise<Result<{ targetSlug: string; moved: number }>> {
  const parsed = mergeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Некорректные данные" };

  const viewer = await getViewer();

  // Модератор указывает тему назначения адресом — идентификаторы он не помнит.
  const { getTopicBySlug } = await import("@/lib/forum/queries");
  const target = await getTopicBySlug(viewer, parsed.data.targetSlug.trim());
  if (!target) return { ok: false, error: "Тема назначения не найдена" };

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
  if (!parsed.success) return { ok: false, error: "Некорректные данные" };

  const result = await splitTopic(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/", "layout");
  return { ok: true, slug: result.value.slug, moved: result.value.moved };
}
