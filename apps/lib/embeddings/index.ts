import { createHash } from "node:crypto";
import { env } from "../env";
import {
  E5_PASSAGE_PREFIX,
  E5_QUERY_PREFIX,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_INPUT_LIMIT
} from "./config";
import { localEmbeddings } from "./local";
import { remoteEmbeddings } from "./remote";
import type { EmbeddingProvider } from "./provider";

export type { EmbeddingProvider } from "./provider";
export * from "./config";

/**
 * The semantic layer's entry point. Everything above it — the worker, the queries, the forms —
 * asks for vectors here and never learns which provider produced them.
 */

/**
 * Whether the forum has a semantic layer at all. An installation with EMBEDDINGS_DRIVER=off
 * keeps working in full; it simply never offers similar topics, duplicate warnings or tag
 * suggestions, and nothing anywhere has to special-case that beyond this one check.
 */
export function semanticEnabled(): boolean {
  return env().EMBEDDINGS_DRIVER !== "off";
}

export function embeddingModel(): string {
  return env().EMBEDDINGS_MODEL;
}

function provider(): EmbeddingProvider {
  return env().EMBEDDINGS_DRIVER === "remote" ? remoteEmbeddings : localEmbeddings;
}

/**
 * e5 models are trained with an asymmetric pair of prefixes and measurably lose accuracy
 * without them. Other families do not use them, so the prefix follows the model name rather
 * than being applied to everything.
 */
function usesE5Prefixes(): boolean {
  return /e5/i.test(env().EMBEDDINGS_MODEL);
}

function trim(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, EMBEDDING_INPUT_LIMIT);
}

async function run(texts: string[], prefix: string): Promise<number[][]> {
  if (!semanticEnabled()) {
    throw new Error("The semantic layer is off (EMBEDDINGS_DRIVER=off)");
  }

  const vectors = await provider().embed(texts.map((text) => `${prefix}${trim(text)}`));

  // A width that does not match the column is not a degraded result, it is a wrong one: the
  // insert would fail deep inside the worker with nothing pointing at the cause.
  for (const vector of vectors) {
    if (vector.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Model ${embeddingModel()} returns ${vector.length} dimensions, but the schema is ` +
          `built for ${EMBEDDING_DIMENSIONS}. Changing width is a migration — see ADR 0005.`
      );
    }
  }

  return vectors;
}

/** Vectors for text being stored. */
export async function embedPassages(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  return run(texts, usesE5Prefixes() ? E5_PASSAGE_PREFIX : "");
}

/** A vector for text being looked for. */
export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await run([text], usesE5Prefixes() ? E5_QUERY_PREFIX : "");
  return vector;
}

/**
 * What a topic is, as far as the model is concerned: its title and its first post. The title
 * is repeated once because it carries more of the topic's meaning per word than the body does,
 * and mean pooling would otherwise drown it in a long opening message.
 */
export function topicText(title: string, body: string): string {
  return trim(`${title}\n\n${title}\n\n${body}`);
}

/**
 * Identifies the text a vector was made from. Together with the model name it answers "is this
 * row still valid", which is what lets a re-embed be skipped and a model change be detected.
 */
export function contentHash(text: string): string {
  return createHash("sha256").update(trim(text)).digest("hex").slice(0, 32);
}
