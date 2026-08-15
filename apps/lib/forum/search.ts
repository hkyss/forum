import { sql } from "drizzle-orm";
import { db } from "../db";
import { toPlainTextWithCode } from "../markdown";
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
  /** HTML ready to insert: the text is escaped and the matches are wrapped in <mark>. */
  snippet: string;
  rank: number;
};

/**
 * ts_headline escapes nothing — it simply inserts separators into the post's original text.
 * So the highlight is marked with a pair of characters markdown never contains, the text is
 * escaped whole, and only then do the sentinels become tags. Otherwise a `<script>` from
 * somebody's post would ride into the results.
 */
const HIGHLIGHT_OPEN = "«‹";
const HIGHLIGHT_CLOSE = "›»";

function highlightToHtml(raw: string): string {
  // ts_headline cuts a window out of the post's markdown, so the window keeps whatever
  // syntax it happened to open: a fence, a backtick, half a link. The sentinels are plain
  // characters and come through the stripping untouched.
  const escaped = toPlainTextWithCode(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  return escaped.split(HIGHLIGHT_OPEN).join("<mark>").split(HIGHLIGHT_CLOSE).join("</mark>");
}

/**
 * Search over topics and posts. The dictionary gives the main results, while trigrams over
 * the title pick up the typos a dictionary is helpless against. There is deliberately no
 * separate search engine — see ADR 0001.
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
   * The access condition is assembled by Drizzle and refers to the table by its real name, so
   * the query below does not alias categories.
   */
  const visible = visibleCategoriesCondition(viewer);
  const categoryFilter = options.categorySlug
    ? sql`and categories.slug = ${options.categorySlug}`
    : sql``;

  /*
   * websearch_to_tsquery understands quotes and minus — the syntax people already know — and
   * never falls over on malformed input, unlike to_tsquery.
   */
  const tsquery = sql`websearch_to_tsquery('forum_search', ${trimmed})`;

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
        'forum_search',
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
