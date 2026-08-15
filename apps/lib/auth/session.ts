import { headers } from "next/headers";
import { cache } from "react";
import type { Role } from "../db/schema";
import { auth } from "./index";

/**
 * A member as the rest of the application sees them. Deliberately narrower than the table
 * row: pages have no business reaching a password hash or Better Auth's own fields.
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
  /** Until it passes, writing is off and reading is on. */
  mutedUntil: Date | null;
  isTrusted: boolean;
};

/**
 * The session is read once per request: React's cache() collapses repeated calls from
 * different components of one render into a single trip to the database.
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
    locale: String(raw.locale ?? "en"),
    timezone: String(raw.timezone ?? "UTC"),
    reputation: Number(raw.reputation ?? 0),
    emailVerified: Boolean(raw.emailVerified),
    twoFactorEnabled: Boolean(raw.twoFactorEnabled),
    banned: Boolean(raw.banned),
    mutedUntil: raw.mutedUntil ? new Date(raw.mutedUntil as string) : null,
    isTrusted: Boolean(raw.isTrusted)
  };
});

/** For places where a missing member is a programmer error, not a scenario. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("This action requires signing in to the forum");
  }
  return user;
}
