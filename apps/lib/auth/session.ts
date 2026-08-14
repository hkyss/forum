import { headers } from "next/headers";
import { cache } from "react";
import type { Role } from "../db/schema";
import { auth } from "./index";

/**
 * Участник в том виде, в каком его видит остальное приложение. Намеренно уже,
 * чем строка в таблице: страницы не должны иметь доступ к хэшу пароля или
 * служебным полям Better Auth.
 */
export type CurrentUser = {
  id: string;
  name: string;
  username: string;
  email: string;
  image: string | null;
  role: Role;
  locale: string;
  timezone: string;
  reputation: number;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  banned: boolean;
  /** Пока не наступил — писать нельзя, читать можно. */
  mutedUntil: Date | null;
  isTrusted: boolean;
};

/**
 * Сессия читается по разу на запрос: cache() из React схлопывает повторные
 * вызовы из разных компонентов одного рендера в один поход в БД.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;

  const raw = session.user as unknown as Record<string, unknown>;

  return {
    id: String(raw.id),
    name: String(raw.name ?? ""),
    username: String(raw.username ?? ""),
    email: String(raw.email ?? ""),
    image: (raw.image as string | null) ?? null,
    role: (raw.role as Role) ?? "member",
    locale: String(raw.locale ?? "ru"),
    timezone: String(raw.timezone ?? "UTC"),
    reputation: Number(raw.reputation ?? 0),
    emailVerified: Boolean(raw.emailVerified),
    twoFactorEnabled: Boolean(raw.twoFactorEnabled),
    banned: Boolean(raw.banned),
    mutedUntil: raw.mutedUntil ? new Date(raw.mutedUntil as string) : null,
    isTrusted: Boolean(raw.isTrusted)
  };
});

/** Для мест, где отсутствие участника — это ошибка программиста, а не сценарий. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("Действие требует входа на форум");
  }
  return user;
}
