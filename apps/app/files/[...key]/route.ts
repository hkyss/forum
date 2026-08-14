import { isSafeKey, storage } from "@/lib/storage";

export const runtime = "nodejs";

/**
 * Раздача загруженных файлов. Через собственный маршрут, а не прямой ссылкой в
 * бакет: так одинаково работают оба драйвера, бакет может оставаться приватным,
 * а заголовки ответа задаём мы.
 *
 * Ключ в адресе случайный, поэтому чужой файл нельзя угадать перебором — но и
 * секретом он не является: тот, у кого есть ссылка, файл получит.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key: segments } = await params;
  const key = segments.join("/");

  if (!isSafeKey(key)) {
    return new Response("Некорректный ключ", { status: 400 });
  }

  const object = await storage().read(key);
  if (!object) {
    return new Response("Файл не найден", { status: 404 });
  }

  const isImage = object.contentType.startsWith("image/");

  return new Response(new Uint8Array(object.body), {
    headers: {
      "Content-Type": object.contentType,
      "Content-Length": String(object.body.byteLength),
      // Имя файла содержит случайную часть и никогда не переиспользуется,
      // поэтому кэшировать можно навсегда.
      "Cache-Control": "public, max-age=31536000, immutable",
      // Всё, кроме картинок, отдаётся вложением: так браузер не станет
      // исполнять содержимое, что бы внутри ни лежало.
      "Content-Disposition": isImage ? "inline" : "attachment",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
