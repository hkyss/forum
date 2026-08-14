import { env } from "../env";
import { localDriver } from "./local";
import { s3Driver } from "./s3";

/**
 * Хранилище файлов за одним интерфейсом. Реализации две — локальный том и
 * S3-совместимое хранилище, — и выбор между ними делает переменная окружения,
 * а не код, который что-то сохраняет.
 *
 * Ключ объекта одинаков в обеих реализациях, поэтому переезд с диска в S3 не
 * требует ни миграции базы, ни изменения ссылок в постах.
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
 * Публичный адрес файла. По умолчанию отдаётся собственным маршрутом: так
 * работают оба драйвера и приватный бакет, а раздачу можно перенести на CDN,
 * задав STORAGE_PUBLIC_BASE_URL.
 */
export function urlFor(key: string): string {
  const base = env().STORAGE_PUBLIC_BASE_URL?.replace(/\/$/, "");
  return base ? `${base}/${key}` : `/files/${key}`;
}

/**
 * Ключ объекта: вид, год-месяц и случайное имя. Раскладка по месяцам не даёт
 * одному каталогу разрастись до сотен тысяч файлов, а случайное имя не даёт
 * угадать чужой файл перебором.
 */
export function buildKey(kind: "avatar" | "attachment", extension: string): string {
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const name = crypto.randomUUID().replace(/-/g, "");

  // Расширение приходит из имени файла, то есть от постороннего. Оставляем
  // только буквы и цифры: иначе «.../etc/passwd» вписал бы в ключ лишние
  // сегменты пути, и ключ перестал бы быть тем, чем притворяется.
  const suffix =
    extension
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 8) || "bin";

  return `${kind}/${month}/${name}.${suffix}`;
}

/** Ключ обязан оставаться внутри хранилища: никаких «..» и абсолютных путей. */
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
