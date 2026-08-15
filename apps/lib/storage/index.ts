import { env } from "../env";
import { localDriver } from "./local";
import { s3Driver } from "./s3";

/**
 * File storage behind one interface. There are two implementations — a local volume and
 * S3-compatible storage — and an environment variable chooses between them, not the code that
 * happens to be saving something.
 *
 * The object key is the same in both, so moving from disk to S3 needs neither a database
 * migration nor a change to the links inside posts.
 */
export type StorageDriver = {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  read(key: string): Promise<{ body: Buffer; contentType: string } | null>;
  remove(key: string): Promise<void>;
};

const globalForStorage = globalThis as unknown as { __forumStorage?: StorageDriver };

export function storage(): StorageDriver {
  globalForStorage.__forumStorage ??= env().STORAGE_DRIVER === "s3" ? s3Driver() : localDriver();
  return globalForStorage.__forumStorage;
}

/**
 * A file's public address. By default it is served by our own route: that works for both
 * drivers and for a private bucket, and delivery can be moved to a CDN by setting
 * STORAGE_PUBLIC_BASE_URL.
 */
export function urlFor(key: string): string {
  const base = env().STORAGE_PUBLIC_BASE_URL?.replace(/\/$/, "");
  return base ? `${base}/${key}` : `/files/${key}`;
}

/**
 * The object key: kind, year-month and a random name. Laying files out by month keeps one
 * directory from growing to hundreds of thousands of entries, and a random name keeps somebody
 * else's file from being guessed by brute force.
 */
export function buildKey(kind: "avatar" | "attachment", extension: string): string {
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const name = crypto.randomUUID().replace(/-/g, "");

  // The extension comes from the filename, which is to say from an outsider. Only letters and
  // digits survive: otherwise ".../etc/passwd" would write extra path segments into the key,
  // and the key would stop being what it pretends to be.
  const suffix =
    extension
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 8) || "bin";

  return `${kind}/${month}/${name}.${suffix}`;
}

/** The key has to stay inside the store: no "..", no absolute paths. */
export function isSafeKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.length <= 200 &&
    !key.startsWith("/") &&
    !key.includes("..") &&
    !key.includes("\\") &&
    /^[a-z0-9/_.-]+$/i.test(key)
  );
}
