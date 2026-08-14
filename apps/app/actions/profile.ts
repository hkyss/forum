"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "@/lib/db";
import { user } from "@/lib/db/schema";
import { LOCALE_COOKIE } from "@/i18n/request";
import { getViewer } from "@/lib/permissions";

const profileSchema = z.object({
  name: z.string().min(1).max(60),
  bio: z.string().max(500).optional(),
  website: z.string().url().max(200).or(z.literal("")).optional(),
  location: z.string().max(80).optional(),
  signature: z.string().max(200).optional(),
  locale: z.enum(["ru", "en"]),
  timezone: z.string().max(60)
});

export async function updateProfileAction(
  input: unknown
): Promise<{ ok: true } | { ok: false; error: string }> {
  const viewer = await getViewer();
  if (!viewer.user) return { ok: false, error: "Требуется вход" };

  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Некорректные данные" };
  }

  const data = parsed.data;

  await db
    .update(user)
    .set({
      name: data.name.trim(),
      bio: data.bio?.trim() || null,
      website: data.website?.trim() || null,
      location: data.location?.trim() || null,
      signature: data.signature?.trim() || null,
      locale: data.locale,
      timezone: data.timezone,
      updatedAt: new Date()
    })
    .where(eq(user.id, viewer.user.id));

  // Язык интерфейса читается из куки: профиль — источник, кука — доставка.
  (await cookies()).set(LOCALE_COOKIE, data.locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax"
  });

  revalidatePath("/settings");
  revalidatePath(`/u/${viewer.user.username}`);
  revalidatePath("/", "layout");

  return { ok: true };
}
