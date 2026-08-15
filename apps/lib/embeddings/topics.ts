import { and, asc, eq, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import { post, topic, topicEmbedding } from "../db/schema";
import {
  contentHash,
  embeddingModel,
  embedPassages,
  EMBEDDING_DIMENSIONS,
  semanticEnabled,
  topicText
} from ".";

/**
 * Keeping topic vectors in step with topic text.
 *
 * Two things can make a row stale: the first post was edited, or the model changed. The first
 * is caught by the content hash, the second by the model name — and both are checked before
 * anything is computed, because embedding is by far the most expensive thing this forum does
 * per topic.
 */

type Candidate = { topicId: string; title: string; body: string };

/** Title plus first post. Only visible topics: a deleted one is not worth a vector. */
function candidateQuery() {
  return db
    .select({
      topicId: topic.id,
      title: topic.title,
      body: post.bodyMarkdown
    })
    .from(topic)
    .innerJoin(post, and(eq(post.topicId, topic.id), eq(post.position, 1)));
}

async function write(candidates: Candidate[]): Promise<number> {
  if (candidates.length === 0) return 0;

  const model = embeddingModel();
  const texts = candidates.map((row) => topicText(row.title, row.body));
  const vectors = await embedPassages(texts);

  for (const [index, candidate] of candidates.entries()) {
    await db
      .insert(topicEmbedding)
      .values({
        topicId: candidate.topicId,
        model,
        dimensions: EMBEDDING_DIMENSIONS,
        contentHash: contentHash(texts[index]),
        embedding: vectors[index]
      })
      .onConflictDoUpdate({
        target: topicEmbedding.topicId,
        set: {
          model,
          dimensions: EMBEDDING_DIMENSIONS,
          contentHash: contentHash(texts[index]),
          embedding: vectors[index],
          createdAt: new Date()
        }
      });
  }

  return candidates.length;
}

/**
 * One topic. Returns what it did so the worker's log says something useful — "unchanged" is
 * the common case once a forum has settled, and it costs one query.
 */
export async function embedTopic(topicId: string): Promise<"written" | "unchanged" | "skipped"> {
  if (!semanticEnabled()) return "skipped";

  const [candidate] = await candidateQuery()
    .where(and(eq(topic.state, "visible"), eq(topic.id, topicId)))
    .limit(1);
  if (!candidate) return "skipped";

  const text = topicText(candidate.title, candidate.body);
  const hash = contentHash(text);

  const [existing] = await db
    .select({ model: topicEmbedding.model, contentHash: topicEmbedding.contentHash })
    .from(topicEmbedding)
    .where(eq(topicEmbedding.topicId, topicId))
    .limit(1);

  if (existing && existing.model === embeddingModel() && existing.contentHash === hash) {
    return "unchanged";
  }

  await write([candidate]);
  return "written";
}

/**
 * The backfill: topics with no vector at all, and topics carrying one from a different model.
 * Bounded per run — a forum switching models has thousands of these, and the daily pass has to
 * finish rather than hold the queue.
 */
export async function embedPendingTopics(limit = 32): Promise<number> {
  if (!semanticEnabled()) return 0;

  const candidates = await candidateQuery()
    .leftJoin(topicEmbedding, eq(topicEmbedding.topicId, topic.id))
    .where(
      and(
        eq(topic.state, "visible"),
        or(isNull(topicEmbedding.topicId), ne(topicEmbedding.model, embeddingModel()))
      )
    )
    .orderBy(asc(topic.createdAt))
    .limit(limit);

  return write(candidates);
}

/** How much of the forum still has no usable vector. Used by the worker to decide to keep going. */
export async function pendingEmbeddingCount(): Promise<number> {
  if (!semanticEnabled()) return 0;

  const [row] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(topic)
    .leftJoin(topicEmbedding, eq(topicEmbedding.topicId, topic.id))
    .where(
      and(
        eq(topic.state, "visible"),
        or(isNull(topicEmbedding.topicId), ne(topicEmbedding.model, embeddingModel()))
      )
    );

  return row?.value ?? 0;
}
