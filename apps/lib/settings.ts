import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { forumSetting } from "./db/schema";

/**
 * Настройки форума. Значения живут в таблице forum_settings по одному ключу на
 * строку; схема и значения по умолчанию — здесь, а не в БД, чтобы новая настройка
 * появлялась вместе с кодом, который её читает, и не требовала миграции.
 */
export const settingsSchema = z.object({
  forumName: z.string().min(1).default("Форум"),
  forumDescription: z.string().default("Место для обсуждений"),
  defaultLocale: z.enum(["ru", "en"]).default("ru"),

  /** open — регистрация всем; invite — по коду; approval — с одобрением; closed — закрыта. */
  registrationMode: z.enum(["open", "invite", "approval", "closed"]).default("open"),
  requireEmailVerification: z.boolean().default(true),
  /** Форум целиком не виден гостям. */
  membersOnly: z.boolean().default(false),

  /** Первый пост новичка уходит в очередь разбора вместо ленты. */
  premoderateFirstPost: z.boolean().default(true),
  /** Сколько принятых постов снимают новичка с премодерации. */
  trustedAfterPosts: z.number().int().min(0).default(3),
  /** Новичкам нельзя ставить ссылки — самый дешёвый барьер от спама. */
  blockLinksForNewMembers: z.boolean().default(true),

  postsPerHour: z.number().int().min(1).default(20),
  topicsPerDay: z.number().int().min(1).default(10),
  signupsPerHourPerIp: z.number().int().min(1).default(5),

  minPostLength: z.number().int().min(1).default(2),
  maxPostLength: z.number().int().min(100).default(32000),
  maxTopicTitleLength: z.number().int().min(10).default(180),
  maxTagsPerTopic: z.number().int().min(0).default(5),

  /** Сколько минут после публикации пост можно править без пометки «изменено». */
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

  digestEnabled: z.boolean().default(true)
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

type Cache = { value: Settings; readAt: number };
const globalForSettings = globalThis as unknown as { __forumSettings?: Cache };

/** Настройки читаются часто и меняются редко, поэтому держатся в памяти минуту. */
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
    console.error("[settings] в БД лежат некорректные значения, взяты умолчания", parsed.error);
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

/** Сбрасывает одну настройку к значению по умолчанию. */
export async function resetSetting(key: SettingKey): Promise<void> {
  await db.delete(forumSetting).where(eq(forumSetting.key, key));
  invalidateSettings();
}
