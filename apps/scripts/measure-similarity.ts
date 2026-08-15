/**
 * Measures the two distance thresholds of the semantic layer against the forum's own content.
 *
 * SIMILAR_MAX_DISTANCE and DUPLICATE_MAX_DISTANCE (lib/embeddings/config.ts) were first set on
 * a seeded corpus of a few dozen topics. That is enough to learn the shape of the band e5 packs
 * everything into, and not enough to place a cut inside it. This script is how the cut gets
 * placed again once a real community has filled the forum up:
 *
 *   npm run semantic:measure
 *   npm run semantic:measure -- --sample 3000 --pairs 40
 *
 * It reads stored vectors only — no model is loaded and nothing is written, so it is safe to
 * run against a live database. What it cannot do is tell a duplicate from a near-miss: that is
 * the judgement the closest-pairs listing at the end exists for. Read those pairs, find where
 * they stop being the same question, and put the thresholds there.
 */
import { sql } from "drizzle-orm";
import { db, sql as rawSql } from "../lib/db";
import { DUPLICATE_MAX_DISTANCE, SIMILAR_MAX_DISTANCE, embeddingModel } from "../lib/embeddings";

/** Thresholds the sweep reports on, low enough to see under both current cuts and past them. */
const SWEEP = [0.04, 0.06, 0.08, 0.1, 0.12, 0.14, 0.15, 0.16, 0.18, 0.2];

/** Random pairs drawn for the noise floor — what "unrelated" measures on this corpus. */
const FLOOR_PAIRS = 100_000;

type Topic = {
  title: string;
  categorySlug: string;
  vector: Float64Array;
};

type Options = { sample: number; pairs: number };

function parseOptions(argv: string[]): Options {
  const value = (flag: string, fallback: number) => {
    const at = argv.indexOf(flag);
    if (at === -1) return fallback;
    const parsed = Number(argv[at + 1]);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
  };

  // The comparison is quadratic, so the sample is what keeps a large forum from turning this
  // into an overnight job. 2000 topics is roughly two million pairs — a few seconds.
  return { sample: value("--sample", 2000), pairs: value("--pairs", 25) };
}

/**
 * Cosine distance, the same measure the `<=>` operator applies in queries. Computed here rather
 * than in the database because every pair is wanted, and pgvector's index answers "the nearest
 * few" — the question this script asks is the other one.
 */
function distance(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let at = 0; at < a.length; at += 1) {
    dot += a[at]! * b[at]!;
    normA += a[at]! * a[at]!;
    normB += b[at]! * b[at]!;
  }

  const magnitude = Math.sqrt(normA) * Math.sqrt(normB);
  return magnitude === 0 ? 1 : 1 - dot / magnitude;
}

function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return NaN;
  const at = Math.min(sorted.length - 1, Math.floor(fraction * sorted.length));
  return sorted[at]!;
}

function show(value: number): string {
  return Number.isNaN(value) ? "  —  " : value.toFixed(3);
}

const CUTS = [0.01, 0.05, 0.25, 0.5, 0.75];

function distribution(values: number[]): void {
  const sorted = [...values].sort((a, b) => a - b);
  console.log(`  ${CUTS.map((f) => `p${f * 100}`.padStart(6)).join("")}`);
  console.log(`  ${CUTS.map((f) => show(percentile(sorted, f)).padStart(6)).join("")}`);
}

async function load(sample: number): Promise<{ topics: Topic[]; total: number; missing: number }> {
  const model = embeddingModel();

  const [counts] = (await db.execute<{ vectors: number; missing: number }>(sql`
    select
      (select count(*) from topic_embeddings where model = ${model})::int as vectors,
      (
        select count(*) from topics
        left join topic_embeddings on topic_embeddings.topic_id = topics.id
          and topic_embeddings.model = ${model}
        where topics.state = 'visible'
          and topics.moderation_state = 'approved'
          and topics.merged_into_id is null
          and topic_embeddings.topic_id is null
      )::int as missing
  `)) as unknown as { vectors: number; missing: number }[];

  /**
   * The same rows the semantic layer itself is allowed to offer: a merged or hidden topic has a
   * vector but never reaches a reader, and counting it would measure a forum nobody sees.
   *
   * Ordering is random so that a sample of a large forum is a sample of all of it rather than
   * of whatever was written first.
   */
  const rows = (await db.execute<{ title: string; category_slug: string; embedding: string }>(sql`
    select topics.title, categories.slug as category_slug, topic_embeddings.embedding::text as embedding
    from topic_embeddings
    join topics on topics.id = topic_embeddings.topic_id
    join categories on categories.id = topics.category_id
    where topic_embeddings.model = ${model}
      and topics.state = 'visible'
      and topics.moderation_state = 'approved'
      and topics.merged_into_id is null
      and topics.duplicate_of_id is null
    order by random()
    limit ${sample}
  `)) as unknown as { title: string; category_slug: string; embedding: string }[];

  const topics = rows.map((row) => ({
    title: String(row.title),
    categorySlug: String(row.category_slug),
    vector: Float64Array.from(JSON.parse(row.embedding) as number[])
  }));

  return { topics, total: counts?.vectors ?? 0, missing: counts?.missing ?? 0 };
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const { topics, total, missing } = await load(options.sample);

  console.log(`Model:            ${embeddingModel()}`);
  console.log(`Vectors stored:   ${total}`);
  console.log(`Topics without:   ${missing}${missing ? "  (run npm run embed:topics)" : ""}`);
  console.log(`Compared here:    ${topics.length}`);

  if (topics.length < 2) {
    console.log("\nNot enough embedded topics to measure anything.");
    return;
  }

  const nearest = new Float64Array(topics.length).fill(Number.POSITIVE_INFINITY);
  // Per threshold, how many topics would be offered at least one neighbour, and how many
  // neighbours in total — the two numbers a threshold is actually chosen on.
  const reached = SWEEP.map(() => new Set<number>());
  const offered = SWEEP.map(() => 0);
  let closest: { a: number; b: number; distance: number }[] = [];

  for (let a = 0; a < topics.length; a += 1) {
    for (let b = a + 1; b < topics.length; b += 1) {
      const apart = distance(topics[a]!.vector, topics[b]!.vector);

      if (apart < nearest[a]!) nearest[a] = apart;
      if (apart < nearest[b]!) nearest[b] = apart;

      for (let cut = 0; cut < SWEEP.length; cut += 1) {
        if (apart >= SWEEP[cut]!) continue;
        reached[cut]!.add(a);
        reached[cut]!.add(b);
        offered[cut] += 2;
      }

      if (apart < SIMILAR_MAX_DISTANCE) {
        closest.push({ a, b, distance: apart });
        // On a forum where the whole corpus sits close together this list would otherwise grow
        // to millions of pairs, and only the head of it is ever read.
        if (closest.length > 5000) {
          closest.sort((one, other) => one.distance - other.distance);
          closest = closest.slice(0, 1000);
        }
      }
    }
  }

  console.log("\nNearest neighbour of each topic");
  distribution([...nearest]);

  const floor: number[] = [];
  for (let drawn = 0; drawn < FLOOR_PAIRS; drawn += 1) {
    const a = Math.floor(Math.random() * topics.length);
    const b = Math.floor(Math.random() * topics.length);
    if (a !== b) floor.push(distance(topics[a]!.vector, topics[b]!.vector));
  }

  console.log("\nRandom pairs — the noise floor");
  distribution(floor);

  console.log("\nWhat each cut would offer");
  console.log("  threshold   topics with a hint   hints per topic");
  for (let cut = 0; cut < SWEEP.length; cut += 1) {
    const share = ((reached[cut]!.size / topics.length) * 100).toFixed(1);
    const per = (offered[cut]! / topics.length).toFixed(2);
    const mark =
      SWEEP[cut] === DUPLICATE_MAX_DISTANCE
        ? "  ← duplicate warning"
        : SWEEP[cut] === SIMILAR_MAX_DISTANCE
          ? "  ← similar topics"
          : "";
    console.log(
      `  ${SWEEP[cut]!.toFixed(2).padEnd(11)} ${`${reached[cut]!.size} (${share}%)`.padEnd(20)} ${per.padEnd(9)}${mark}`
    );
  }

  /**
   * The part that cannot be automated. Everything above says how many pairs a threshold catches;
   * only reading the pairs says whether catching them is right.
   */
  closest.sort((one, other) => one.distance - other.distance);
  console.log(`\nClosest pairs under ${SIMILAR_MAX_DISTANCE} — where the cut is judged`);
  if (closest.length === 0) {
    console.log("  none: no two topics on this forum come that close");
  }
  for (const pair of closest.slice(0, options.pairs)) {
    const one = topics[pair.a]!;
    const other = topics[pair.b]!;
    const together =
      one.categorySlug === other.categorySlug ? one.categorySlug : "across categories";
    console.log(`  ${pair.distance.toFixed(3)}  ${one.title}`);
    console.log(`         ${other.title}   [${together}]`);
  }
}

main()
  .then(() => rawSql.end())
  .then(() => process.exit(0))
  .catch(async (error: unknown) => {
    console.error(error);
    await rawSql.end();
    process.exit(1);
  });
