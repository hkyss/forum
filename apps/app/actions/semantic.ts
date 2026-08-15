"use server";

import { z } from "zod";
import { consumeRate } from "@/lib/forum/antispam";
import { topicHints, type TopicHints } from "@/lib/embeddings/queries";
import { getViewer } from "@/lib/permissions";

/**
 * The semantic layer as the new-topic form sees it. Nothing here changes anything, so there is
 * no revalidation and no redirect — it answers a question the form asks while a person types.
 */

const hintsSchema = z.object({
  title: z.string().max(180),
  body: z.string().max(4000).optional(),
  categoryId: z.string().uuid().optional()
});

const NOTHING: TopicHints = { duplicates: [], tags: [] };

export async function topicHintsAction(input: unknown): Promise<TopicHints> {
  const parsed = hintsSchema.safeParse(input);
  if (!parsed.success) return NOTHING;

  const viewer = await getViewer();
  if (!viewer.user) return NOTHING;

  // Embedding is the most expensive thing a request can ask for on the local driver, and this
  // one is triggered by typing. The form debounces, but the limit is what actually holds when
  // the call comes from somewhere else.
  const withinRate = await consumeRate(`hints:${viewer.user.id}`, 60, 60);
  if (!withinRate) return NOTHING;

  // A model that fails to load must not take the form down with it: hints are an addition to
  // writing a topic, never a condition of it.
  try {
    return await topicHints(viewer, parsed.data);
  } catch (error) {
    console.error("topic hints failed", error);
    return NOTHING;
  }
}
