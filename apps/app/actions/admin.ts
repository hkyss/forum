"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/permissions";
import { settingsSchema, updateSettings } from "@/lib/settings";

export async function updateSettingsAction(
  input: unknown
): Promise<{ ok: true } | { ok: false; error: string }> {
  const viewer = await getViewer();
  if (viewer.role !== "admin") {
    return { ok: false, error: "Настройки меняет администратор" };
  }

  const parsed = settingsSchema.partial().safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные значения" };
  }

  await updateSettings(parsed.data, viewer.user?.id ?? null);

  // Название и режим регистрации видны в шапке на каждой странице.
  revalidatePath("/", "layout");
  return { ok: true };
}
