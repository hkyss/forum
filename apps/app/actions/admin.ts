"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/permissions";
import { settingsSchema, updateSettings } from "@/lib/settings";
import { err, toForumErrorKey, type ForumError } from "@/lib/errors";

export async function updateSettingsAction(
  input: unknown
): Promise<{ ok: true } | { ok: false; error: ForumError }> {
  const viewer = await getViewer();
  if (viewer.role !== "admin") {
    return { ok: false, error: err("settingsAreAdminOnly") };
  }

  const parsed = settingsSchema.partial().safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: err(toForumErrorKey(parsed.error.issues[0]?.message)) };
  }

  await updateSettings(parsed.data, viewer.user?.id ?? null);

  // The forum name and registration mode show up in the header on every page.
  revalidatePath("/", "layout");
  return { ok: true };
}
