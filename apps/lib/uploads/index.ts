import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../db";
import { upload, user } from "../db/schema";
import { canWriteAtAll, type Viewer } from "../permissions";
import { consumeRate } from "../forum/antispam";
import { getSettings } from "../settings";
import { buildKey, storage, urlFor } from "../storage";

export type UploadResult =
  | { ok: true; id: string; url: string; name: string; isImage: boolean }
  | { ok: false; error: string };

/**
 * Картинки пересобираются заново, а не сохраняются как пришли. Это разом решает
 * три задачи: срезает EXIF с геометкой и моделью камеры, ограничивает размер
 * полотна и гарантирует, что внутри действительно картинка, а не переименованный
 * исполняемый файл.
 */
const MAX_IMAGE_SIDE = 1600;
const AVATAR_SIDE = 400;

/**
 * SVG не принимается ни при каких настройках: это XML со скриптами внутри, и
 * отдача его с нашего домена равносильна открытому XSS.
 */
const FORBIDDEN_TYPES = new Set(["image/svg+xml", "text/html", "application/xhtml+xml"]);

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

export async function acceptUpload(
  viewer: Viewer,
  file: File,
  kind: "avatar" | "attachment"
): Promise<UploadResult> {
  const me = viewer.user;
  if (!me) return { ok: false, error: "Требуется вход" };
  if (!canWriteAtAll(viewer)) {
    return { ok: false, error: "Загрузка доступна участникам с подтверждённой почтой" };
  }

  const settings = await getSettings();

  if (file.size === 0) return { ok: false, error: "Пустой файл" };
  if (file.size > settings.maxUploadBytes) {
    const limit = Math.round(settings.maxUploadBytes / 1024 / 1024);
    return { ok: false, error: `Файл больше ${limit} МБ` };
  }

  const declaredType = file.type.toLowerCase();
  if (FORBIDDEN_TYPES.has(declaredType)) {
    return { ok: false, error: "Такой тип файла не принимается" };
  }

  const allowed = kind === "avatar" ? [...IMAGE_TYPES] : settings.allowedUploadTypes;
  if (!allowed.includes(declaredType)) {
    return { ok: false, error: "Такой тип файла не разрешён на форуме" };
  }

  // Двадцать файлов в час на участника: загрузка дороже поста и для диска, и для
  // процессора, поэтому у неё свой счётчик.
  const withinRate = await consumeRate(`upload:${me.id}`, 20, 3600);
  if (!withinRate) {
    return { ok: false, error: "Слишком много загрузок за час. Сделайте паузу." };
  }

  const original = Buffer.from(await file.arrayBuffer());
  const checksum = createHash("sha256").update(original).digest("hex");

  // Один и тот же файл, загруженный повторно, не занимает место дважды.
  const [existing] = await db
    .select()
    .from(upload)
    .where(and(eq(upload.checksum, checksum), eq(upload.kind, kind)))
    .limit(1);

  if (existing) {
    return {
      ok: true,
      id: existing.id,
      url: urlFor(existing.storageKey),
      name: existing.originalName,
      isImage: existing.mimeType.startsWith("image/")
    };
  }

  const isImage = IMAGE_TYPES.has(declaredType);
  let body: Buffer = original;
  let mimeType = declaredType;
  let extension = extensionOf(file.name, declaredType);
  let width: number | null = null;
  let height: number | null = null;

  if (isImage) {
    const processed = await processImage(original, kind, declaredType);
    if (!processed) return { ok: false, error: "Не удалось прочитать изображение" };

    body = processed.body;
    mimeType = processed.mimeType;
    extension = processed.extension;
    width = processed.width;
    height = processed.height;
  }

  const key = buildKey(kind, extension);
  await storage().put(key, body, mimeType);

  const [row] = await db
    .insert(upload)
    .values({
      uploaderId: me.id,
      kind,
      storageKey: key,
      originalName: safeName(file.name),
      mimeType,
      sizeBytes: body.byteLength,
      width,
      height,
      checksum
    })
    .returning({ id: upload.id });

  if (kind === "avatar") {
    await db
      .update(user)
      .set({ image: urlFor(key) })
      .where(eq(user.id, me.id));
  }

  return {
    ok: true,
    id: row.id,
    url: urlFor(key),
    name: safeName(file.name),
    isImage
  };
}

async function processImage(
  input: Buffer,
  kind: "avatar" | "attachment",
  declaredType: string
): Promise<{
  body: Buffer;
  mimeType: string;
  extension: string;
  width: number;
  height: number;
} | null> {
  try {
    // Анимацию у gif и webp надо сохранить, иначе картинка «умрёт» при пересборке.
    const animated = declaredType === "image/gif" || declaredType === "image/webp";
    const pipeline = sharp(input, { animated, limitInputPixels: 100_000_000 });
    const meta = await pipeline.metadata();
    if (!meta.width || !meta.height) return null;

    const resized =
      kind === "avatar"
        ? pipeline.resize(AVATAR_SIDE, AVATAR_SIDE, { fit: "cover", position: "attention" })
        : pipeline.resize(MAX_IMAGE_SIDE, MAX_IMAGE_SIDE, {
            fit: "inside",
            withoutEnlargement: true
          });

    // Метаданные не переносятся: sharp по умолчанию их отбрасывает, и это ровно
    // то поведение, которое здесь нужно.
    const output =
      declaredType === "image/gif"
        ? await resized.gif().toBuffer({ resolveWithObject: true })
        : declaredType === "image/png"
          ? await resized.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
          : await resized.webp({ quality: 82 }).toBuffer({ resolveWithObject: true });

    const mimeType =
      declaredType === "image/gif"
        ? "image/gif"
        : declaredType === "image/png"
          ? "image/png"
          : "image/webp";

    return {
      body: output.data,
      mimeType,
      extension: mimeType.split("/")[1],
      width: output.info.width,
      height: output.info.height
    };
  } catch {
    return null;
  }
}

function extensionOf(name: string, mimeType: string): string {
  const fromName = name.includes(".") ? (name.split(".").pop() ?? "") : "";
  if (/^[a-z0-9]{1,5}$/i.test(fromName)) return fromName.toLowerCase();
  return mimeType.split("/")[1]?.replace(/[^a-z0-9]/g, "") || "bin";
}

/**
 * Имя показывается человеку и попадает в заголовок ответа, поэтому из него
 * вычищаются управляющие символы, кавычки и слэши: перевод строки в имени файла
 * позволил бы подделать заголовок ответа.
 */
function safeName(name: string): string {
  const cleaned = [...name]
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      if (code < 0x20 || code === 0x7f) return false;
      return char !== '"' && char !== "\\";
    })
    .join("")
    .slice(0, 120)
    .trim();

  return cleaned || "файл";
}
