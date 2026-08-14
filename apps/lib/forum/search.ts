import { sql } from "drizzle-orm";
import { db } from "../db";
import { visibleCategoriesCondition, type Viewer } from "../permissions";

export type SearchHit = {
  topicId: string;
  topicSlug: string;
  title: string;
  categoryName: string;
  categorySlug: string;
  position: number;
  authorName: string | null;
  authorUsername: string | null;
  createdAt: Date;
  /** Готовый к вставке HTML: текст экранирован, совпадения обёрнуты в <mark>. */
  snippet: string;
  rank: number;
};

/**
 * ts_headline ничего не экранирует — он просто вставляет разделители в исходный
 * текст сообщения. Поэтому подсветка помечается парой символов, которых в
 * markdown не бывает, текст экранируется целиком, и только потом сентинелы
 * превращаются в теги. Иначе `<script>` из чужого поста уехал бы в выдачу.
 */
const HIGHLIGHT_OPEN = "«‹";
const HIGHLIGHT_CLOSE = "›»";

function highlightToHtml(raw: string): string {
  const escaped = raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  return escaped.split(HIGHLIGHT_OPEN).join("<mark>").split(HIGHLIGHT_CLOSE).join("</mark>");
}

/**
 * Поиск по темам и сообщениям. Русская морфология даёт основную выдачу, а
 * триграммы по заголовку добирают опечатки, на которых словарь бессилен.
 * Отдельного поискового движка нет намеренно — см. ADR 0001.
 */
export async function search(
  viewer: Viewer,
  query: string,
  options: { page?: number; perPage?: number; categorySlug?: string } = {}
): Promise<{ items: SearchHit[]; total: number; page: number; pageCount: number }> {
  const trimmed = query.trim();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 20;

  if (trimmed.length < 2) {
    return { items: [], total: 0, page: 1, pageCount: 1 };
  }

  /*
   * Условие доступа собирается Drizzle и ссылается на таблицу по её настоящему
   * имени, поэтому в запросе ниже categories не переименовывается алиасом.
   */
  const visible = visibleCategoriesCondition(viewer);
  const categoryFilter = options.categorySlug
    ? sql`and categories.slug = ${options.categorySlug}`
    : sql``;

  /*
   * websearch_to_tsquery понимает кавычки и минус, то есть привычный людям
   * синтаксис, и никогда не падает на кривом вводе — в отличие от to_tsquery.
   */
  const tsquery = sql`websearch_to_tsquery('russian', ${trimmed})`;

  const rows = await db.execute<{
    topic_id: string;
    topic_slug: string;
    title: string;
    category_name: string;
    category_slug: string;
    position: number;
    author_name: string | null;
    author_username: string | null;
    created_at: Date;
    snippet: string;
    rank: number;
    total: number;
  }>(sql`
    with matched as (
      select
        posts.id         as post_id,
        posts.topic_id   as topic_id,
        posts.position   as position,
        posts.body_markdown as body_markdown,
        posts.created_at as created_at,
        posts.author_id  as author_id,
        topics.slug      as topic_slug,
        topics.title     as title,
        categories.name  as category_name,
        categories.slug  as category_slug,
        ts_rank(posts.search_vector, ${tsquery})
          + ts_rank(topics.search_vector, ${tsquery}) * 2
          + similarity(topics.title, ${trimmed}) as rank
      from posts
      join topics on topics.id = posts.topic_id
      join categories on categories.id = topics.category_id
      where posts.state = 'visible'
        and posts.moderation_state = 'approved'
        and topics.state = 'visible'
        and (
          posts.search_vector @@ ${tsquery}
          or topics.search_vector @@ ${tsquery}
          or topics.title % ${trimmed}
        )
        and (${visible})
        ${categoryFilter}
    )
    select
      matched.topic_id,
      matched.topic_slug,
      matched.title,
      matched.category_name,
      matched.category_slug,
      matched.position,
      users.name     as author_name,
      users.username as author_username,
      matched.created_at,
      ts_headline(
        'russian',
        matched.body_markdown,
        ${tsquery},
        'MaxWords=40, MinWords=15, ShortWord=3, MaxFragments=1, StartSel=«‹, StopSel=›»'
      ) as snippet,
      matched.rank,
      count(*) over () :: int as total
    from matched
    left join users on users.id = matched.author_id
    order by matched.rank desc, matched.created_at desc
    limit ${perPage}
    offset ${(page - 1) * perPage}
  `);

  const list = rows as unknown as Array<Record<string, unknown>>;
  const total = list.length ? Number(list[0].total) : 0;

  return {
    items: list.map((row) => ({
      topicId: String(row.topic_id),
      topicSlug: String(row.topic_slug),
      title: String(row.title),
      categoryName: String(row.category_name),
      categorySlug: String(row.category_slug),
      position: Number(row.position),
      authorName: (row.author_name as string | null) ?? null,
      authorUsername: (row.author_username as string | null) ?? null,
      createdAt: new Date(row.created_at as string),
      snippet: highlightToHtml(String(row.snippet)),
      rank: Number(row.rank)
    })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / perPage))
  };
}
