"use server";

import { revalidatePath } from "next/cache";
import { markAllRead, markRead } from "@/lib/notifications/queries";
import { getViewer } from "@/lib/permissions";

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
