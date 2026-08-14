import { NextResponse } from "next/server";
import { renderMarkdown } from "@/lib/markdown";
import { getViewer } from "@/lib/permissions";

/**
 * Предпросмотр рендерится тем же конвейером, что и опубликованный пост, поэтому
 * увиденное перед публикацией совпадает с тем, что появится в теме.
 */
export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer.user) {
    return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { body?: unknown } | null;
  if (typeof body?.body !== "string") {
    return NextResponse.json({ error: "Ожидается поле body" }, { status: 400 });
  }

  const source = body.body.slice(0, 64_000);
  const { html } = await renderMarkdown(source);

  return NextResponse.json({ html });
}
