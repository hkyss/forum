import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { tag, topicTag } from "../db/schema";
import { visibleCategoriesCondition, type Viewer } from "../permissions";
import {
  DUPLICATE_MAX_DISTANCE,
  embedQuery,
  semanticEnabled,
  SIMILAR_MAX_DISTANCE,
  topicText
} from ".";

/**
 * Reading the semantic layer.
 *
 * Every query here passes the vector it is searching around as a literal parameter rather than
 * joining to the row that holds it. That is not style: pgvector only reaches for the HNSW index
 * when one side of `<=>` is a constant, and a join turns the whole thing into a sequential scan
 * over every topic on the forum.
 *
 * Category visibility is applied in the same query as the distance, for the same reason it is
 * applied in the same query in search: filtering afterwards would quietly hand a reader the
 * count of what they cannot see.
 */

export type SimilarTopic = {
  id: string;
  slug: string;
  title: string;
  categoryName: string;
  categorySlug: string;
  categoryColor: string | null;
  postsCount: number;
  lastPostAt: Date;
  /** Cosine distance: 0 is the same text, 1 is unrelated. */
  distance: number;
};

type Row = {
  id: string;
  slug: string;
  title: string;
  category_name: string;
  category_slug: string;
  category_color: string | null;
  posts_count: number;
  last_post_at: string;
  distance: number;
};

function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

async function nearest(
  viewer: Viewer,
  vector: number[],
  options: { limit: number; maxDistance: number; excludeTopicId?: string; categoryId?: string }
): Promise<SimilarTopic[]> {
  const visible = visibleCategoriesCondition(viewer);
  const literal = toVectorLiteral(vector);

  const exclusion = options.excludeTopicId
    ? sql`and topics.id <> ${options.excludeTopicId}::uuid`
    : sql``;

  const scope = options.categoryId
    ? sql`and topics.category_id = ${options.categoryId}::uuid`
    : sql``;

  const rows = await db.execute<Row>(sql`
    select
      topics.id             as id,
      topics.slug           as slug,
      topics.title          as title,
      categories.name       as category_name,
      categories.slug       as category_slug,
      categories.color      as category_color,
      topics.posts_count    as posts_count,
      topics.last_post_at   as last_post_at,
      topic_embeddings.embedding <=> ${literal}::vector as distance
    from topic_embeddings
    join topics on topics.id = topic_embeddings.topic_id
    join categories on categories.id = topics.category_id
    where topics.state = 'visible'
      and topics.moderation_state = 'approved'
      and topics.merged_into_id is null
      -- A topic already known to repeat another has nothing to add: offering it would send a
      -- reader one hop short of the conversation they want.
      and topics.duplicate_of_id is null
      ${exclusion}
      ${scope}
      and (${visible})
      and topic_embeddings.embedding <=> ${literal}::vector < ${options.maxDistance}
    order by topic_embeddings.embedding <=> ${literal}::vector
    limit ${options.limit}
  `);

  return (rows as unknown as Row[]).map((row) => ({
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    categoryName: String(row.category_name),
    categorySlug: String(row.category_slug),
    categoryColor: row.category_color,
    postsCount: Number(row.posts_count),
    lastPostAt: new Date(row.last_post_at),
    distance: Number(row.distance)
  }));
}

/** The source topic's own vector. Absent while the worker has not reached it yet. */
async function vectorOf(topicId: string): Promise<number[] | null> {
  const rows = await db.execute<{ embedding: string }>(sql`
    select embedding::text as embedding from topic_embeddings where topic_id = ${topicId}::uuid
  `);

  const raw = (rows as unknown as { embedding: string }[])[0]?.embedding;
  return raw ? (JSON.parse(raw) as number[]) : null;
}

/**
 * "People also discussed this." Shown under a topic, so it costs one extra query on a page
 * that is already reading a lot — and returns nothing at all rather than a weak list when the
 * forum has no close neighbours.
 */
export async function similarTopics(
  viewer: Viewer,
  topicId: string,
  limit = 5
): Promise<SimilarTopic[]> {
  if (!semanticEnabled()) return [];

  const vector = await vectorOf(topicId);
  if (!vector) return [];

  return nearest(viewer, vector, {
    limit,
    maxDistance: SIMILAR_MAX_DISTANCE,
    excludeTopicId: topicId
  });
}

/**
 * What the author may be about to duplicate, judged while they are still typing. The threshold
 * is much stricter than for similar topics: this one interrupts someone mid-thought, and a
 * warning that cries wolf is worse than no warning.
 */
async function duplicateCandidates(
  viewer: Viewer,
  vector: number[],
  categoryId: string | undefined,
  limit = 3
): Promise<SimilarTopic[]> {
  return nearest(viewer, vector, {
    limit,
    maxDistance: DUPLICATE_MAX_DISTANCE,
    categoryId
  });
}

/**
 * Tags the forum already uses for topics like this one. Taken from the nearest topics rather
 * than from a model: the community's own habits are the answer, and they change without anyone
 * retraining anything.
 */
async function suggestTags(
  viewer: Viewer,
  vector: number[],
  limit = 5
): Promise<{ slug: string; name: string }[]> {
  // A wider net than the duplicate check: tags come from neighbours, not from twins.
  const neighbours = await nearest(viewer, vector, {
    limit: 8,
    maxDistance: SIMILAR_MAX_DISTANCE
  });
  if (neighbours.length === 0) return [];

  const rows = await db
    .select({ slug: tag.slug, name: tag.name, uses: sql<number>`count(*)::int` })
    .from(topicTag)
    .innerJoin(tag, eq(tag.id, topicTag.tagId))
    .where(
      inArray(
        topicTag.topicId,
        neighbours.map((row) => row.id)
      )
    )
    .groupBy(tag.slug, tag.name)
    .orderBy(desc(sql`count(*)`), asc(tag.name))
    .limit(limit);

  return rows.map((row) => ({ slug: row.slug, name: row.name }));
}

export type TopicHints = {
  duplicates: SimilarTopic[];
  tags: { slug: string; name: string }[];
};

const NO_HINTS: TopicHints = { duplicates: [], tags: [] };

/**
 * Everything the semantic layer has to say about a topic being written: what it may repeat,
 * and what the community tags topics like it with.
 *
 * Both answers come from one vector. They are asked for together because they are computed
 * from the same words at the same moment, and embedding a half-typed title twice per keystroke
 * is the difference between a hint and a heater — on the local driver the model runs inside
 * the process serving the request.
 */
export async function topicHints(
  viewer: Viewer,
  input: { title: string; body?: string; categoryId?: string }
): Promise<TopicHints> {
  if (!semanticEnabled()) return NO_HINTS;

  const title = input.title.trim();
  // Below this a title carries no meaning to compare against — "help" is not a topic yet.
  if (title.length < 8) return NO_HINTS;

  const vector = await embedQuery(topicText(title, input.body ?? ""));
  return topicHintsFor(viewer, vector, input.categoryId);
}

/**
 * The half of the hints that is database work, given a vector someone else produced. Split out
 * because it is where the answers are actually decided — thresholds, visibility, which tags
 * win — and because that can then be checked against a real database without a model in the
 * way.
 */
export async function topicHintsFor(
  viewer: Viewer,
  vector: number[],
  categoryId?: string
): Promise<TopicHints> {
  const [duplicates, tags] = await Promise.all([
    duplicateCandidates(viewer, vector, categoryId),
    suggestTags(viewer, vector)
  ]);

  return { duplicates, tags };
}
