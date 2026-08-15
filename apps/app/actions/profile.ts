"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  digestPreference,
  notificationPreference,
  notificationTypeEnum,
  user
} from "@/lib/db/schema";
import { LOCALE_COOKIE } from "@/i18n/request";
import { DEFAULT_CHANNELS } from "@/lib/notifications/dispatch";
import { getViewer } from "@/lib/permissions";
import { err, toForumErrorKey, type ForumError } from "@/lib/errors";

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
): Promise<{ ok: true } | { ok: false; error: ForumError }> {
  const viewer = await getViewer();
  if (!viewer.user) return { ok: false, error: err("signInRequired") };

  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: err(toForumErrorKey(parsed.error.issues[0]?.message)) };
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

  // The interface language is read from a cookie: the profile is the source, the cookie is delivery.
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

const mailSchema = z.object({
  emailNotifications: z.boolean(),
  digestEnabled: z.boolean(),
  digestFrequency: z.enum(["daily", "weekly"])
});

/**
 * Mail settings. One switch covers every notification type: nobody is going to sort through
 * eleven kinds one by one, but turning mail back on after unsubscribing from a letter has to be
 * possible.
 */
export async function updateMailPreferencesAction(
  input: unknown
): Promise<{ ok: true } | { ok: false; error: ForumError }> {
  const viewer = await getViewer();
  if (!viewer.user) return { ok: false, error: err("signInRequired") };

  const parsed = mailSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidData") };

  const { emailNotifications, digestEnabled, digestFrequency } = parsed.data;
  const userId = viewer.user.id;

  for (const type of notificationTypeEnum.enumValues) {
    await db
      .insert(notificationPreference)
      // The row this creates decides every channel, not just mail. Without the push default
      // written in, saving mail settings would quietly turn off the push channel for someone
      // who had never opened it — the column's own default is "off" for every type.
      .values({ userId, type, email: emailNotifications, push: DEFAULT_CHANNELS[type].push })
      .onConflictDoUpdate({
        target: [notificationPreference.userId, notificationPreference.type],
        set: { email: emailNotifications }
      });
  }

  await db
    .insert(digestPreference)
    .values({ userId, enabled: digestEnabled, frequency: digestFrequency })
    .onConflictDoUpdate({
      target: digestPreference.userId,
      set: { enabled: digestEnabled, frequency: digestFrequency }
    });

  revalidatePath("/settings");
  return { ok: true };
}
