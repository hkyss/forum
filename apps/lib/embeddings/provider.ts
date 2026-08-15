/**
 * One interface, two implementations — the same shape as file storage, and for the same
 * reason: which one is in use is an environment variable, not a decision made by the code that
 * happens to need a vector (ADR 0005).
 */
export type EmbeddingProvider = {
  /** The exact model name. It is stored beside every vector, because vectors from different models are not comparable. */
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
};
