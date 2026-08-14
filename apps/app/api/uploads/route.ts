import { NextResponse } from "next/server";
import { acceptUpload } from "@/lib/uploads";
import { getViewer } from "@/lib/permissions";

export const dynamic = "force-dynamic";
// Пересборка картинки требует времени и памяти — держим её на Node, а не на edge.
export const runtime = "nodejs";

export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer.user) {
    return NextResponse.json({ error: "Требуется вход" }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Ожидается multipart/form-data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Файл не передан" }, { status: 400 });
  }

  const kind = form.get("kind") === "avatar" ? "avatar" : "attachment";
  const result = await acceptUpload(viewer, file, kind);

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 422 });
  }

  return NextResponse.json({
    id: result.id,
    url: result.url,
    name: result.name,
    isImage: result.isImage
  });
}
