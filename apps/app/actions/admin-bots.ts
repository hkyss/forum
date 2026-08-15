"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createBot, retireBot, setBotMode, updateBot } from "@/lib/admin/bots";
import { BOT_ACTIONS, BOT_CONDITIONS, BOT_TRIGGERS } from "@/lib/bots/labels";
import { getViewer } from "@/lib/permissions";
import { err, toForumErrorKey, type ForumError } from "@/lib/errors";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: ForumError };

const MODES = ["off", "observing", "active"] as const;
const REASONS = ["spam", "abuse", "off_topic", "illegal", "other"] as const;

/**
 * The shape of a draft, checked before it reaches the domain. What a *sensible* draft is —
 * which condition needs which parameter, and which of them the chosen trigger can answer — is
 * decided in lib/admin/bots.ts, where the vocabulary lives.
 */
const botSchema = z.object({
  name: z.string().min(2).max(80),
  explanation: z.string().max(500).nullable().optional(),
  trigger: z.enum(BOT_TRIGGERS),
  mode: z.enum(MODES),
  conditions: z
    .array(
      z.object({
        kind: z.enum(BOT_CONDITIONS),
        numberValue: z.number().int().nullable().optional(),
        flagValue: z.boolean().nullable().optional(),
        textValues: z.array(z.string().max(200)).max(200).nullable().optional(),
        categoryIds: z.array(z.string().uuid()).max(50).optional(),
        tagIds: z.array(z.string().uuid()).max(50).optional()
      })
    )
    .max(20),
  actions: z
    .array(
      z.object({
        kind: z.enum(BOT_ACTIONS),
        reason: z.enum(REASONS).nullable().optional(),
        targetCategoryId: z.string().uuid().nullable().optional(),
        note: z.string().max(300).nullable().optional()
      })
    )
    .max(10)
});

export async function createBotAction(input: unknown): Promise<Result<{ id: string }>> {
  const parsed = botSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: err(toForumErrorKey(parsed.error.issues[0]?.message)) };
  }

  const result = await createBot(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/admin/bots");
  return { ok: true, id: result.value.id };
}

export async function updateBotAction(id: string, input: unknown): Promise<Result<{ id: string }>> {
  const parsed = botSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: err(toForumErrorKey(parsed.error.issues[0]?.message)) };
  }

  const result = await updateBot(await getViewer(), id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/admin/bots");
  revalidatePath(`/admin/bots/${id}`);
  return { ok: true, id };
}

export async function setBotModeAction(id: string, mode: unknown): Promise<Result> {
  const parsed = z.enum(MODES).safeParse(mode);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await setBotMode(await getViewer(), id, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/admin/bots");
  revalidatePath(`/admin/bots/${id}`);
  return { ok: true };
}

export async function retireBotAction(id: string): Promise<Result> {
  const result = await retireBot(await getViewer(), id);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/admin/bots");
  return { ok: true };
}
