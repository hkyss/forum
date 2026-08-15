import { NextResponse } from "next/server";
import { renderMarkdown } from "@/lib/markdown";
import { getViewer } from "@/lib/permissions";

/**
 * The preview is rendered by the same pipeline as a published post, so what you see before
 * publishing matches what lands in the topic.
 */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer.user) {
    return NextResponse.json({ error: "Sign-in required" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { body?: unknown } | null;
  if (typeof body?.body !== "string") {
    return NextResponse.json({ error: "A body field is expected" }, { status: 400 });
  }

  const source = body.body.slice(0, 64_000);
  const { html } = await renderMarkdown(source);

  return NextResponse.json({ html });
}
