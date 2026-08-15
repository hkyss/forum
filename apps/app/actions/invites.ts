"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { err, type ForumError } from "@/lib/errors";
import {
  createInvite,
  resendInvite,
  revokeInvite,
  sendInviteLetter,
  INVITE_MAX_USES
} from "@/lib/invites";
import { getViewer } from "@/lib/permissions";

/**
 * Actions carry the name of a refusal, not a sentence: the caller is a client
 * component with a message catalogue, and only it knows the reader's language.
 */
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: ForumError };

const createSchema = z.object({
  email: z.string().max(200).optional(),
  uses: z.number().int().min(1).max(INVITE_MAX_USES).optional(),
  expiresInDays: z.number().int().min(1).max(365).optional()
});

export async function createInviteAction(
  input: unknown
): Promise<Result<{ code: string; url: string; sent: boolean }>> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const viewer = await getViewer();
  const result = await createInvite(viewer, parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  // An addressed invite is pointless unless it reaches the address, so the
  // letter goes out with the code rather than by a second deliberate act.
  const email = parsed.data.email?.trim().toLowerCase();
  if (email && viewer.user) {
    await sendInviteLetter({
      to: email,
      code: result.value.code,
      invitedBy: viewer.user.name,
      expiresAt: result.value.expiresAt
    });
  }

  revalidatePath("/invites");
  revalidatePath("/admin/invites");
  return { ok: true, code: result.value.code, url: result.value.url, sent: Boolean(email) };
}

export async function revokeInviteAction(id: string): Promise<Result> {
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await revokeInvite(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/invites");
  revalidatePath("/admin/invites");
  return { ok: true };
}

export async function resendInviteAction(id: string): Promise<Result<{ email: string }>> {
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const result = await resendInvite(await getViewer(), parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  return { ok: true, email: result.value.email };
}
