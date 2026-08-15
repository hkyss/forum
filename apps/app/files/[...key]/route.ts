import { canReadForum, getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { isSafeKey, storage } from "@/lib/storage";

export const runtime = "nodejs";

/**
 * Serving uploaded files. Through our own route rather than a direct link into the bucket:
 * that way both drivers behave identically, the bucket may stay private, and we set the
 * response headers.
 *
 * The key in the address is random, so somebody else's file cannot be guessed by brute force —
 * but on an open forum it is not a secret either: whoever has the link gets the file. A forum
 * closed to guests is the one case where that is not enough, and the gate below is the whole
 * of the difference. It is only a gate on this route: with STORAGE_PUBLIC_BASE_URL set the
 * addresses point at a CDN instead and delivery stops passing through here at all.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const [viewer, settings] = await Promise.all([getViewer(), getSettings()]);
  const open = canReadForum(viewer, settings);

  // The same answer a missing file gets: which attachments a closed forum holds is not
  // something to tell the person being kept out of it.
  if (!open) {
    return new Response("File not found", { status: 404 });
  }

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
      // Publicly only while the forum is open: once the answer depends on who is asking, a
      // shared cache holding one would hand it to the next person past the gate.
      "Cache-Control": settings.membersOnly
        ? "private, max-age=31536000, immutable"
        : "public, max-age=31536000, immutable",
      // Everything but images is served as an attachment: that way the browser will not
      // execute the contents, whatever they turn out to be.
      "Content-Disposition": isImage ? "inline" : "attachment",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
