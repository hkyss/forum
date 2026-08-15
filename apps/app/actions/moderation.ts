"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  applySanction,
  approvePost,
  decideMembership,
  fileReport,
  moveTopic,
  resolveReport,
  setPostVisibility,
  setTopicFlags
} from "@/lib/moderation/actions";
import { getViewer } from "@/lib/permissions";
import { err, type ForumError } from "@/lib/errors";

type Result = { ok: true } | { ok: false; error: ForumError };

const flagsSchema = z.object({
  topicId: z.string().uuid(),
  isPinned: z.boolean().optional(),
  isLocked: z.boolean().optional(),
  reason: z.string().max(200).optional()
});

export async function setTopicFlagsAction(input: unknown): Promise<Result> {
  const parsed = flagsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await setTopicFlags(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/t/${result.value.slug}`);
  return { ok: true };
}

const moveSchema = z.object({
  topicId: z.string().uuid(),
  categorySlug: z.string().min(1),
  reason: z.string().max(200).optional()
});

export async function moveTopicAction(input: unknown): Promise<Result> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await moveTopic(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/t/${result.value.slug}`);
  return { ok: true };
}

const visibilitySchema = z.object({
  postId: z.string().uuid(),
  state: z.enum(["visible", "hidden"]),
  reason: z.string().max(200).optional()
});

export async function setPostVisibilityAction(input: unknown): Promise<Result> {
  const parsed = visibilitySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await setPostVisibility(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/t/${result.value.topicSlug}`);
  return { ok: true };
}

export async function approvePostAction(postId: string): Promise<Result> {
  const result = await approvePost(await getViewer(), { postId });
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/moderation");
  revalidatePath(`/t/${result.value.topicSlug}`);
  return { ok: true };
}

const membershipSchema = z.object({
  userId: z.string().min(1),
  approve: z.boolean(),
  reason: z.string().max(200).optional()
});

export async function decideMembershipAction(input: unknown): Promise<Result> {
  const parsed = membershipSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await decideMembership(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/moderation");
  return { ok: true };
}

const sanctionSchema = z.object({
  userId: z.string().min(1),
  kind: z.enum(["warning", "mute", "ban"]),
  reason: z.string().min(3).max(500),
  days: z.number().int().min(0).max(3650).optional()
});

export async function applySanctionAction(input: unknown): Promise<Result> {
  const parsed = sanctionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const { days, ...rest } = parsed.data;
  const result = await applySanction(await getViewer(), {
    ...rest,
    expiresAt: days && days > 0 ? new Date(Date.now() + days * 86_400_000) : null
  });

  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/moderation");
  return { ok: true };
}

const reportSchema = z.object({
  targetType: z.enum(["post", "topic", "private_message", "user"]),
  targetId: z.string().min(1),
  reason: z.enum(["spam", "abuse", "off_topic", "illegal", "other"]),
  details: z.string().max(1000).optional()
});

export async function fileReportAction(input: unknown): Promise<Result> {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await fileReport(await getViewer(), parsed.data);
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

const resolveSchema = z.object({
  reportId: z.string().uuid(),
  state: z.enum(["resolved", "rejected"]),
  note: z.string().max(500).optional()
});

export async function resolveReportAction(input: unknown): Promise<Result> {
  const parsed = resolveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await resolveReport(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/moderation");
  return { ok: true };
}
