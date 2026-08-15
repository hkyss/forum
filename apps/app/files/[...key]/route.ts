import { isSafeKey, storage } from "@/lib/storage";

export const runtime = "nodejs";

/**
 * Serving uploaded files. Through our own route rather than a direct link into the bucket:
 * that way both drivers behave identically, the bucket may stay private, and we set the
 * response headers.
 *
 * The key in the address is random, so somebody else's file cannot be guessed by brute force —
 * but it is not a secret either: whoever has the link gets the file.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key: segments } = await params;
  const key = segments.join("/");

  if (!isSafeKey(key)) {
    return new Response("Invalid key", { status: 400 });
  }

  const object = await storage().read(key);
  if (!object) {
    return new Response("File not found", { status: 404 });
  }

  const isImage = object.contentType.startsWith("image/");

  return new Response(new Uint8Array(object.body), {
    headers: {
      "Content-Type": object.contentType,
      "Content-Length": String(object.body.byteLength),
      // The filename carries a random part and is never reused, so it can be cached forever.
      "Cache-Control": "public, max-age=31536000, immutable",
      // Everything but images is served as an attachment: that way the browser will not
      // execute the contents, whatever they turn out to be.
      "Content-Disposition": isImage ? "inline" : "attachment",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
