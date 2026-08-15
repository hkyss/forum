"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createPost, createTopic, deletePost, editPost } from "@/lib/forum/write";
import { postToQuote } from "@/lib/forum/queries";
import { getViewer } from "@/lib/permissions";
import { err, type ForumError } from "@/lib/errors";

/**
 * Server actions are a thin shell: parse the input, take the viewer, call the domain
 * operation, drop the page cache. There is deliberately not one rights check here — they live
 * inside lib/forum/write.
 */

const replySchema = z.object({
  topicId: z.string().uuid(),
  body: z.string().min(1),
  replyToPostId: z.string().uuid().optional()
});

export type ActionResult = { ok: true; redirectTo?: string } | { ok: false; error: ForumError };

export async function replyToTopicAction(input: unknown): Promise<ActionResult> {
  const parsed = replySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const viewer = await getViewer();
  const result = await createPost(viewer, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/t/${result.value.topicSlug}`);
  return {
    ok: true,
    redirectTo: `/t/${result.value.topicSlug}#post-${result.value.position}`
  };
}

/**
 * The text to quote is fetched when the button is pressed rather than shipped with every post
 * on the page: a topic of twenty posts would otherwise travel to the browser twice over, once
 * rendered and once as its source.
 */
export async function quotePostAction(
  input: unknown
): Promise<{ ok: true; body: string; author: string | null } | { ok: false; error: ForumError }> {
  const parsed = z.object({ postId: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const viewer = await getViewer();
  const row = await postToQuote(viewer, parsed.data.postId);
  if (!row) return { ok: false, error: err("postNotFound") };

  return { ok: true, body: row.body, author: row.author };
}

const topicSchema = z.object({
  categorySlug: z.string().min(1),
  title: z.string().min(3),
  body: z.string().min(1),
  tagSlugs: z.array(z.string()).max(10).optional(),
  poll: z
    .object({
      question: z.string().min(3).max(300),
      options: z.array(z.string()).min(2).max(20),
      maxChoices: z.number().int().min(1).max(20).optional(),
      isAnonymous: z.boolean().optional(),
      daysOpen: z.number().int().min(0).max(365).nullable().optional()
    })
    .optional()
});

export async function createTopicAction(input: unknown): Promise<ActionResult> {
  const parsed = topicSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const viewer = await getViewer();
  const result = await createTopic(viewer, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/");
  revalidatePath(`/c/${parsed.data.categorySlug}`);
  return { ok: true, redirectTo: `/t/${result.value.slug}` };
}

const editSchema = z.object({
  postId: z.string().uuid(),
  body: z.string().min(1),
  reason: z.string().max(200).optional()
});

export async function editPostAction(input: unknown): Promise<ActionResult> {
  const parsed = editSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const viewer = await getViewer();
  const result = await editPost(viewer, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/t/${result.value.topicSlug}`);
  return { ok: true, redirectTo: `/t/${result.value.topicSlug}#post-${result.value.position}` };
}

const deleteSchema = z.object({
  postId: z.string().uuid(),
  reason: z.string().max(200).optional()
});

export async function deletePostAction(input: unknown): Promise<ActionResult> {
  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const viewer = await getViewer();
  const result = await deletePost(viewer, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/t/${result.value.topicSlug}`);
  return { ok: true };
}
