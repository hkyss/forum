import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { env } from "../env";
import type { EmbeddingProvider } from "./provider";

/**
 * A multilingual model running in this process. The default for a self-hosted forum: no key,
 * no account, no outbound request once the weights are on disk.
 *
 * It runs on the WebAssembly build of ONNX Runtime, not the native one, and that is deliberate
 * rather than incidental. `onnxruntime-node` ships prebuilt binaries linked against glibc, so
 * it will not load on an Alpine image — which is what this project runs, in development and in
 * production alike. The WASM build has no native binary at all and therefore runs anywhere Node
 * runs: musl or glibc, arm64 or x86_64, no build toolchain in the image.
 *
 * That is why package.json carries this override:
 *
 *     "onnxruntime-node": "npm:onnxruntime-web@…"
 *
 * transformers.js imports `onnxruntime-node` statically, with no fallback, so the choice has to
 * be made at resolution time. Both packages implement the same `onnxruntime-common` interface,
 * which is what makes the substitution work. It also drops roughly 200 MB of native binaries
 * from the image.
 *
 * The cost is speed: a few tens of milliseconds per topic instead of a few. For work that
 * happens once per published topic, in a background worker, that is not a price worth paying a
 * portability problem to avoid.
 *
 * The weights are fetched once on first use and cached under EMBEDDINGS_CACHE_DIR, which lives
 * inside the storage volume — so a restart does not re-download them, and an image that bakes
 * them in at build time never reaches the network at all.
 */

type Extractor = (
  texts: string[],
  options: { pooling: "mean"; normalize: boolean }
) => Promise<{ tolist(): number[][] }>;

let loading: Promise<Extractor> | null = null;

/**
 * Where the runtime's own .wasm files live. Without an explicit path the loader reaches for a
 * `blob:` URL, which Node's ESM loader refuses outright.
 */
function wasmDirectory(): string {
  const resolve = createRequire(join(process.cwd(), "package.json"));
  // The package's entry point already sits in dist/ beside the .wasm files, and it is the only
  // path its `exports` map lets anyone resolve.
  return `${dirname(resolve.resolve("onnxruntime-web"))}/`;
}

async function extractor(): Promise<Extractor> {
  // Imported lazily so that neither the browser bundle nor an installation running on `remote`
  // or `off` ever pays for loading the runtime.
  loading ??= (async () => {
    const { pipeline, env: runtime } = await import("@huggingface/transformers");

    runtime.cacheDir = env().EMBEDDINGS_CACHE_DIR;

    const wasm = runtime.backends.onnx.wasm as {
      numThreads: number;
      proxy: boolean;
      wasmPaths: string;
    };
    // One thread, in this thread: the multi-threaded path spawns a worker from a blob URL, and
    // a proxied session does the same. Neither exists in Node.
    wasm.numThreads = 1;
    wasm.proxy = false;
    wasm.wasmPaths = wasmDirectory();

    const pipe = await pipeline("feature-extraction", env().EMBEDDINGS_MODEL, {
      // Quantised: about a third of the size and a fraction of the memory, at a loss too small
      // to see in "which of these topics are alike".
      dtype: "q8"
    });

    return pipe as unknown as Extractor;
  })();

  return loading;
}

export const localEmbeddings: EmbeddingProvider = {
  get model() {
    return env().EMBEDDINGS_MODEL;
  },

  async embed(texts: string[]): Promise<number[][]> {
    const run = await extractor();
    const output = await run(texts, { pooling: "mean", normalize: true });
    return output.tolist();
  }
};
