import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { post, topic } from "@/lib/db/schema";

/**
 * Постоянная ссылка на сообщение по его идентификатору.
 *
 * Номер сообщения привязан к теме, а модератор темы двигает: объединяет,
 * разделяет, переносит. Идентификатор не меняется никогда, поэтому ссылка
 * такого вида переживает любую перестановку и приводит туда, где сообщение
 * лежит сейчас.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return new Response("Некорректная ссылка", { status: 400 });
  }

  const [row] = await db
    .select({ slug: topic.slug, position: post.position })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(eq(post.id, id))
    .limit(1);

  if (!row) {
    return new Response("Сообщение не найдено", { status: 404 });
  }

  // Права проверит сама страница темы: сюда попадают и те, кому её не видно.
  redirect(`/t/${row.slug}#post-${row.position}`);
}
