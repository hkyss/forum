import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { env } from "../env";
import type { StorageDriver } from "./index";

/**
 * Файлы на локальном томе. Умолчание для self-hosted установки: ничего не надо
 * настраивать, бэкап — это архив каталога.
 */
export function localDriver(): StorageDriver {
  const root = resolve(env().STORAGE_LOCAL_PATH);

  /**
   * Ключ уже проверен вызывающим кодом, но путь всё равно сверяется с корнем:
   * это последний рубеж между чужим вводом и файловой системой.
   */
  function pathFor(key: string): string {
    const full = resolve(join(root, key));
    if (full !== root && !full.startsWith(`${root}/`)) {
      throw new Error("Ключ ведёт за пределы хранилища");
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

/** Тип берётся из расширения ключа: он наш, а не пользовательский. */
export function contentTypeOf(key: string): string {
  const extension = key.split(".").pop()?.toLowerCase() ?? "";
  return TYPES[extension] ?? "application/octet-stream";
}
