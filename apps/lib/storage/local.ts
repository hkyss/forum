import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { env } from "../env";
import type { StorageDriver } from "./index";

/**
 * Files on a local volume. The default for a self-hosted installation: nothing to configure,
 * and a backup is an archive of a directory.
 */
export function localDriver(): StorageDriver {
  const root = resolve(env().STORAGE_LOCAL_PATH);

  /**
   * The key was already checked by the caller, but the path is still verified against the
   * root: this is the last line between outside input and the file system.
   */
  function pathFor(key: string): string {
    const full = resolve(join(root, key));
    if (full !== root && !full.startsWith(`${root}/`)) {
      throw new Error("The key leads outside the store");
    }
    return full;
  }

  return {
    async put(key, body) {
      const path = pathFor(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body);
    },

    async read(key) {
      try {
        const body = await readFile(pathFor(key));
        return { body, contentType: contentTypeOf(key) };
      } catch {
        return null;
      }
    },

    async remove(key) {
      await rm(pathFor(key), { force: true });
    }
  };
}

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8"
};

/** The type comes from the key's extension: the key is ours, not the user's. */
export function contentTypeOf(key: string): string {
  const extension = key.split(".").pop()?.toLowerCase() ?? "";
  return TYPES[extension] ?? "application/octet-stream";
}
