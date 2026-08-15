"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  leaveConversation,
  markConversationRead,
  sendMessage,
  startConversation,
  toggleIgnore
} from "@/lib/messaging/write";
import { getViewer } from "@/lib/permissions";
import { err, type ForumError } from "@/lib/errors";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: ForumError };

const startSchema = z.object({
  usernames: z.array(z.string().min(1)).min(1).max(10),
  subject: z.string().min(2).max(180),
  body: z.string().min(1)
});

export async function startConversationAction(
  input: unknown
): Promise<Result<{ conversationId: string }>> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("subjectAndBodyMissing") };

  const result = await startConversation(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/messages");
  return { ok: true, conversationId: result.value.conversationId };
}

const sendSchema = z.object({
  conversationId: z.string().uuid(),
  body: z.string().min(1)
});

export async function sendMessageAction(input: unknown): Promise<Result> {
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await sendMessage(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/messages/${parsed.data.conversationId}`);
  revalidatePath("/messages");
  return { ok: true };
}

export async function markConversationReadAction(conversationId: string): Promise<void> {
  await markConversationRead(await getViewer(), conversationId);
  revalidatePath("/messages");
}

export async function leaveConversationAction(conversationId: string): Promise<Result> {
  const result = await leaveConversation(await getViewer(), conversationId);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/messages");
  return { ok: true };
}

export async function toggleIgnoreAction(username: string): Promise<Result<{ ignored: boolean }>> {
  const result = await toggleIgnore(await getViewer(), username);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/u/${username}`);
  return { ok: true, ignored: result.value.ignored };
}
