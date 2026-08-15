"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { markAllRead, markRead } from "@/lib/notifications/queries";
import { removePushSubscription, savePushSubscription } from "@/lib/notifications/push";
import { getViewer } from "@/lib/permissions";
import { err, type ForumError } from "@/lib/errors";

export async function markAllReadAction(): Promise<void> {
  const viewer = await getViewer();
  await markAllRead(viewer);
  revalidatePath("/notifications");
}

export async function markReadAction(id: string): Promise<void> {
  const viewer = await getViewer();
  await markRead(viewer, id);
  revalidatePath("/notifications");
}

/**
 * The two ends of a browser subscription. What comes in is what a push service handed the
 * browser, so it is taken at face value after a shape check — nothing here is a right, and the
 * worst a bad endpoint can do is fail to deliver.
 */
const subscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  p256dh: z.string().min(1).max(255),
  auth: z.string().min(1).max(255),
  userAgent: z.string().max(255).optional()
});

export async function savePushSubscriptionAction(
  input: unknown
): Promise<{ ok: true } | { ok: false; error: ForumError }> {
  const parsed = subscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: err("invalidSubscription") };

  const viewer = await getViewer();
  if (!viewer.user) return { ok: false, error: err("signInRequired") };

  await savePushSubscription(viewer, parsed.data);
  return { ok: true };
}

export async function removePushSubscriptionAction(endpoint: string): Promise<void> {
  const viewer = await getViewer();
  await removePushSubscription(viewer, endpoint);
}
