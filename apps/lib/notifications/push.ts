import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { notificationPreference, notificationTypeEnum, pushSubscription } from "../db/schema";
import { pushEnabled } from "../env";
import type { Viewer } from "../permissions";
import { DEFAULT_CHANNELS } from "./dispatch";

/**
 * The browser end of the push channel.
 *
 * A subscription is a browser, not a person: the same member signing in from a laptop and a
 * phone has two, and each of them expires on its own schedule. That is why the endpoint is the
 * key here and why removing one never touches the others.
 */

export type PushSubscriptionInput = {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
};

export async function savePushSubscription(
  viewer: Viewer,
  input: PushSubscriptionInput
): Promise<void> {
  const person = viewer.user;
  if (!person || !pushEnabled()) return;

  const [existing] = await db
    .select({ id: pushSubscription.id })
    .from(pushSubscription)
    .where(eq(pushSubscription.userId, person.id))
    .limit(1);

  await db
    .insert(pushSubscription)
    .values({
      userId: person.id,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent: input.userAgent ?? null
    })
    // A browser may hand back the same endpoint after a permission is granted twice, and it
    // may hand it to a different member on a shared machine. Either way the endpoint belongs
    // to whoever subscribed last.
    .onConflictDoUpdate({
      target: pushSubscription.endpoint,
      set: {
        userId: person.id,
        p256dh: input.p256dh,
        auth: input.auth,
        userAgent: input.userAgent ?? null,
        lastUsedAt: sql`now()`
      }
    });

  // Granting permission is the member saying yes to push; it would be strange to ask again in
  // a settings matrix. Only the first subscription writes preferences, so a second device
  // never revives what someone has since switched off.
  if (existing) return;

  for (const type of notificationTypeEnum.enumValues) {
    if (!DEFAULT_CHANNELS[type].push) continue;

    await db
      .insert(notificationPreference)
      .values({ userId: person.id, type, push: true })
      .onConflictDoUpdate({
        target: [notificationPreference.userId, notificationPreference.type],
        set: { push: true }
      });
  }
}

/** Called when a browser gives up its permission, and by the worker when an endpoint dies. */
export async function removePushSubscription(viewer: Viewer, endpoint: string): Promise<void> {
  const person = viewer.user;
  if (!person) return;

  await db
    .delete(pushSubscription)
    .where(and(eq(pushSubscription.userId, person.id), eq(pushSubscription.endpoint, endpoint)));
}
