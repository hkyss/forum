import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../db";
import { upload, user } from "../db/schema";
import { canWriteAtAll, type Viewer } from "../permissions";
import { consumeRate } from "../forum/antispam";
import { getSettings } from "../settings";
import { buildKey, storage, urlFor } from "../storage";
import { err, type ForumError } from "../errors";

export type UploadResult =
  | { ok: true; id: string; url: string; name: string; isImage: boolean }
  | { ok: false; error: ForumError };

/**
 * Images are re-encoded rather than stored as they arrived. That settles three things at
 * once: it strips EXIF with its geotag and camera model, bounds the canvas size, and
 * guarantees that what is inside really is an image and not a renamed executable.
 */
const MAX_IMAGE_SIDE = 1600;
const AVATAR_SIDE = 400;

/**
 * SVG is refused under any settings: it is XML with scripts inside, and serving it from our
 * own domain is equivalent to open XSS.
 */
const FORBIDDEN_TYPES = new Set(["image/svg+xml", "text/html", "application/xhtml+xml"]);

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

export async function acceptUpload(
  viewer: Viewer,
  file: File,
  kind: "avatar" | "attachment"
): Promise<UploadResult> {
  const me = viewer.user;
  if (!me) return { ok: false, error: err("signInRequired") };
  if (!canWriteAtAll(viewer)) {
    return { ok: false, error: err("uploadsNeedVerifiedEmail") };
  }

  const settings = await getSettings();

  if (file.size === 0) return { ok: false, error: err("emptyFile") };
  if (file.size > settings.maxUploadBytes) {
    const limit = Math.round(settings.maxUploadBytes / 1024 / 1024);
    return { ok: false, error: err("fileTooLarge", { limit }) };
  }

  const declaredType = file.type.toLowerCase();
  if (FORBIDDEN_TYPES.has(declaredType)) {
    return { ok: false, error: err("fileTypeRejected") };
  }

  const allowed = kind === "avatar" ? [...IMAGE_TYPES] : settings.allowedUploadTypes;
  if (!allowed.includes(declaredType)) {
    return { ok: false, error: err("fileTypeNotAllowed") };
  }

  // Twenty files an hour per member: an upload costs more than a post, both on disk and on
  // the processor, so it has a counter of its own.
  const withinRate = await consumeRate(`upload:${me.id}`, 20, 3600);
  if (!withinRate) {
    return { ok: false, error: err("tooManyUploads") };
  }

  const original = Buffer.from(await file.arrayBuffer());
  const checksum = createHash("sha256").update(original).digest("hex");

  // The same file uploaded again does not take up space twice.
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
    if (!processed) return { ok: false, error: err("imageUnreadable") };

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
    // Animation in gif and webp has to be kept, or the picture dies on re-encoding.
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

    // Metadata is not carried over: sharp discards it by default, and that is exactly the
    // behaviour wanted here.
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
 * The name is shown to a person and lands in a response header, so control characters,
 * quotes and slashes are cleaned out of it: a newline in a filename would allow a response
 * header to be forged.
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

  return cleaned || "file";
}
