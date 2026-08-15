import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { forumSetting } from "./db/schema";

/**
 * Forum settings. The values live in the forum_settings table, one key per row; the schema
 * and the defaults live here rather than in the database, so a new setting arrives together
 * with the code that reads it and needs no migration.
 */
export const settingsSchema = z.object({
  forumName: z.string().min(1).default("Forum"),
  forumDescription: z.string().default("A place for discussions"),
  defaultLocale: z.enum(["en", "ru"]).default("en"),

  /** open — anyone registers; invite — by code; approval — reviewed; closed — shut. */
  registrationMode: z.enum(["open", "invite", "approval", "closed"]).default("open"),
  requireEmailVerification: z.boolean().default(true),
  /** The whole forum is invisible to guests. */
  membersOnly: z.boolean().default(false),

  /**
   * How many live invites a member holds at once. Zero means only moderators and the admin
   * invite. The quota counts unspent codes rather than people who arrived: once someone comes
   * in, a place frees up.
   */
  memberInviteQuota: z.number().int().min(0).default(3),
  /** After how many days a code stops working. */
  inviteExpiryDays: z.number().int().min(1).max(365).default(14),

  /** A newcomer's first post goes to the review queue instead of the feed. */
  premoderateFirstPost: z.boolean().default(true),
  /** How many accepted posts lift a newcomer out of pre-moderation. */
  trustedAfterPosts: z.number().int().min(0).default(3),
  /** Newcomers may not post links — the cheapest barrier against spam. */
  blockLinksForNewMembers: z.boolean().default(true),

  postsPerHour: z.number().int().min(1).default(20),
  topicsPerDay: z.number().int().min(1).default(10),
  signupsPerHourPerIp: z.number().int().min(1).default(5),

  minPostLength: z.number().int().min(1).default(2),
  maxPostLength: z.number().int().min(100).default(32000),
  maxTopicTitleLength: z.number().int().min(10).default(180),
  maxTagsPerTopic: z.number().int().min(0).default(5),

  /** For how many minutes after publishing a post can be edited without an "edited" mark. */
  silentEditWindowMinutes: z.number().int().min(0).default(5),

  maxUploadBytes: z
    .number()
    .int()
    .min(1024)
    .default(10 * 1024 * 1024),
  allowedUploadTypes: z
    .array(z.string())
    .default(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"]),

  reputationPerReaction: z.number().int().default(1),
  reputationPerSolution: z.number().int().default(15),
  reputationPerTopic: z.number().int().default(2),

  digestEnabled: z.boolean().default(true),

  /**
   * The main switch for outgoing mail. Off means nothing leaves the forum — not verification,
   * not notifications, not the digest. What was suppressed still reaches the email log, so a
   * forum with mail off can still be asked what it would have sent.
   */
  emailEnabled: z.boolean().default(true),

  /**
   * The addresses the forum may write to. Empty means everyone, which is the ordinary state of
   * a live forum; a filled list belongs to a copy under development, where mail must reach the
   * team and no one else. An entry is a whole address, or a domain written as `@example.com`.
   */
  emailAllowlist: z
    .array(z.string())
    .default([])
    .transform((list) => list.map((entry) => entry.trim().toLowerCase()).filter(Boolean))
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

type Cache = { value: Settings; readAt: number };
const globalForSettings = globalThis as unknown as { __forumSettings?: Cache };

/** Settings are read often and change rarely, so they are held in memory for a minute. */
const CACHE_TTL_MS = 60_000;

export async function getSettings(): Promise<Settings> {
  const cached = globalForSettings.__forumSettings;
  if (cached && Date.now() - cached.readAt < CACHE_TTL_MS) {
    return cached.value;
  }

  const rows = await db.select().from(forumSetting);
  const stored: Record<string, unknown> = {};
  for (const row of rows) {
    stored[row.key] = row.value;
  }

  const parsed = settingsSchema.safeParse(stored);
  const value = parsed.success ? parsed.data : DEFAULT_SETTINGS;
  if (!parsed.success) {
    console.error("[settings] invalid values in the database, defaults used", parsed.error);
  }

  globalForSettings.__forumSettings = { value, readAt: Date.now() };
  return value;
}

export async function updateSettings(
  patch: Partial<Settings>,
  updatedById: string | null
): Promise<Settings> {
  const current = await getSettings();
  const next = settingsSchema.parse({ ...current, ...patch });

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    await db
      .insert(forumSetting)
      .values({ key, value: next[key as SettingKey], updatedById })
      .onConflictDoUpdate({
        target: forumSetting.key,
        set: { value: next[key as SettingKey], updatedById, updatedAt: new Date() }
      });
  }

  invalidateSettings();
  return next;
}

export function invalidateSettings(): void {
  globalForSettings.__forumSettings = undefined;
}

/** Resets one setting to its default. */
export async function resetSetting(key: SettingKey): Promise<void> {
  await db.delete(forumSetting).where(eq(forumSetting.key, key));
  invalidateSettings();
}
