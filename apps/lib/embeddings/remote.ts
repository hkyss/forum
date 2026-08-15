import { env } from "../env";
import type { EmbeddingProvider } from "./provider";

/**
 * An OpenAI-compatible `/v1/embeddings` endpoint. Deliberately not tied to one vendor: the
 * same shape is spoken by hosted providers and by anything self-hosted next door — Ollama,
 * llama.cpp, LM Studio, a text-embeddings-inference container.
 *
 * A community that wants better vectors than the local model, or wants the CPU back, points
 * EMBEDDINGS_ENDPOINT at one of those and changes nothing else.
 */
type EmbeddingResponse = {
  data?: { embedding: number[]; index: number }[];
  error?: { message?: string };
};

export const remoteEmbeddings: EmbeddingProvider = {
  get model() {
    return env().EMBEDDINGS_MODEL;
  },

  async embed(texts: string[]): Promise<number[][]> {
    const endpoint = env().EMBEDDINGS_ENDPOINT;
    if (!endpoint) {
      throw new Error("EMBEDDINGS_DRIVER=remote requires EMBEDDINGS_ENDPOINT to be set");
    }

    const key = env().EMBEDDINGS_API_KEY;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(key ? { authorization: `Bearer ${key}` } : {})
      },
      body: JSON.stringify({ model: env().EMBEDDINGS_MODEL, input: texts })
    });

    const payload = (await response.json().catch(() => null)) as EmbeddingResponse | null;

    if (!response.ok || !payload?.data) {
      const detail = payload?.error?.message ?? `HTTP ${response.status}`;
      throw new Error(`Embedding endpoint refused the request: ${detail}`);
    }

    // The order of the results is not promised by every implementation, so it is restored from
    // the index each item carries rather than assumed.
    return [...payload.data].sort((a, b) => a.index - b.index).map((item) => item.embedding);
  }
};
