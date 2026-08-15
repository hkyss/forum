/**
 * Fills in the topic vectors the semantic layer runs on.
 *
 * The worker does this on its own — on publish, and once a night for anything it missed. This
 * script exists for the two moments when waiting for the night is wrong: right after enabling
 * the semantic layer on a forum that already has content, and right after changing the model,
 * when every stored vector is suddenly from the wrong one.
 *
 *   npm run embed:topics
 *
 * Safe to run repeatedly and safe to interrupt: it embeds only what is missing or stale, and
 * whatever it managed to write stays written.
 */
import { embeddingModel, semanticEnabled } from "../lib/embeddings";
import { embedPendingTopics, pendingEmbeddingCount } from "../lib/embeddings/topics";
import { sql as rawSql } from "../lib/db";

const BATCH = 32;

async function main(): Promise<void> {
  if (!semanticEnabled()) {
    console.log("EMBEDDINGS_DRIVER=off — nothing to do.");
    return;
  }

  const total = await pendingEmbeddingCount();
  if (total === 0) {
    console.log(`Every topic already has a vector from ${embeddingModel()}.`);
    return;
  }

  console.log(`${total} topics to embed with ${embeddingModel()}…`);

  const startedAt = Date.now();
  let done = 0;

  // Looping rather than one large call: the model holds a batch in memory at once, and a forum
  // with ten thousand topics would otherwise ask it to hold all of them.
  for (;;) {
    const written = await embedPendingTopics(BATCH);
    if (written === 0) break;

    done += written;
    console.log(`  ${done}/${total}`);
  }

  const seconds = Math.round((Date.now() - startedAt) / 1000);
  console.log(`Done: ${done} topics in ${seconds}s.`);
}

main()
  .then(() => rawSql.end())
  .then(() => process.exit(0))
  .catch(async (error: unknown) => {
    console.error(error);
    await rawSql.end();
    process.exit(1);
  });
