/**
 * Shape of the semantic layer, with no dependencies at all — the schema, the worker and the
 * browser-side forms all read these, and pulling any of them into the others' bundle would be
 * a mistake.
 *
 * The dimension is a compile-time constant on purpose. A pgvector column is typed `vector(N)`
 * and its index is built for that N, so a model with a different width is a migration, not a
 * setting (ADR 0005).
 */
export const EMBEDDING_DIMENSIONS = 384;

/**
 * Multilingual by necessity: an English-language interface says nothing about the language a
 * community writes in, and a single-language model would silently stop working for half of
 * them.
 */
export const DEFAULT_EMBEDDING_MODEL = "Xenova/multilingual-e5-small";

/**
 * e5 models are trained with these prefixes and lose a noticeable amount of accuracy without
 * them: one marks the text being stored, the other the text being looked for.
 */
export const E5_PASSAGE_PREFIX = "passage: ";
export const E5_QUERY_PREFIX = "query: ";

/**
 * The two distance thresholds, and the thing to know about them: they belong to the model
 * above, not to cosine distance in general. e5 packs everything into a narrow band — with
 * normalised vectors, unrelated forum topics sit around 0.17–0.24 apart, not near 1.0. A
 * threshold copied from another model's documentation would either match everything or nothing.
 *
 * Measured over the topics of a seeded forum:
 *
 *   0.04   two topics that are the same question worded differently
 *   0.09   "which forums did you use" vs "which editor do you use" — same shape, different subject
 *   0.12   loosely related
 *   0.17+  the noise floor: unrelated pairs
 *
 * That is a small corpus, and these are the first numbers worth revisiting once a real
 * community has filled a forum up. Changing EMBEDDINGS_MODEL invalidates both.
 *
 * `npm run semantic:measure` re-measures all of this against the forum's own topics: where the
 * noise floor actually sits, how much each cut would offer, and the closest pairs to read
 * before moving one. Nothing below was measured that way — the seeded corpus is too small for
 * the numbers it prints to mean anything.
 *
 * The two classes overlap, and no threshold separates them cleanly: a real paraphrase measured
 * 0.102, while two unrelated questions that merely share a shape ("which forums do you use" /
 * "which editor do you use") measured 0.094. These cuts are therefore a judgement about which
 * mistake is cheaper, not a boundary discovered in the data.
 */
export const SIMILAR_MAX_DISTANCE = 0.15;

/**
 * A stricter bar for the warning shown while a title is being typed: near-paraphrases only,
 * not everything on a related subject.
 *
 * Checked against titles written to be duplicates of seeded ones — "a poll with one answer
 * option" landed at 0.079 against "a poll with one choice", and "how to make the topic list
 * query faster" at just over 0.10 against "how do I speed up the topic list query". At 0.10 the
 * second was missed, which is the failure that matters: a warning nobody sees costs the reader
 * nothing, while a duplicate that gets published costs a moderator a merge.
 */
export const DUPLICATE_MAX_DISTANCE = 0.12;

/** How much text goes into one topic vector. Beyond this the model truncates anyway. */
export const EMBEDDING_INPUT_LIMIT = 1600;
