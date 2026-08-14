import { and, asc, desc, eq, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import {
  category,
  post,
  tag,
  topic,
  topicReadState,
  topicTag,
  user,
  type Role
} from "../db/schema";
import { isModeratorOf, visibleCategoriesCondition, type Viewer } from "../permissions";

export const TOPICS_PER_PAGE = 25;
export const POSTS_PER_PAGE = 20;

export type CategorySummary = {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  description: string | null;
  color: string | null;
  icon: string | null;
  mode: "discussion" | "qa";
  view: "list" | "gallery";
  isArchived: boolean;
  minRoleRead: Role;
  minRoleCreateTopic: Role;
  minRoleReply: Role;
  topicsCount: number;
  postsCount: number;
  lastPostAt: Date | null;
  children: CategorySummary[];
};

/**
 * Дерево категорий, доступных на чтение. Глубина ровно два уровня, поэтому
 * сборка — один запрос и одна группировка, без рекурсии (см. ADR 0002).
 */
export async function listCategories(viewer: Viewer): Promise<CategorySummary[]> {
  const rows = await db
    .select()
    .from(category)
    .where(visibleCategoriesCondition(viewer))
    .orderBy(asc(category.position), asc(category.name));

  const asSummary = (row: (typeof rows)[number]): CategorySummary => ({
    id: row.id,
    parentId: row.parentId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    color: row.color,
    icon: row.icon,
    mode: row.mode,
    view: row.view,
    isArchived: row.isArchived,
    minRoleRead: row.minRoleRead,
    minRoleCreateTopic: row.minRoleCreateTopic,
    minRoleReply: row.minRoleReply,
    topicsCount: row.topicsCount,
    postsCount: row.postsCount,
    lastPostAt: row.lastPostAt,
    children: []
  });

  const byId = new Map<string, CategorySummary>();
  for (const row of rows) byId.set(row.id, asSummary(row));

  const roots: CategorySummary[] = [];
  for (const summary of byId.values()) {
    const parent = summary.parentId ? byId.get(summary.parentId) : undefined;
    if (parent) parent.children.push(summary);
    else roots.push(summary);
  }

  return roots;
}

export async function getCategoryBySlug(
  viewer: Viewer,
  slug: string
): Promise<CategorySummary | null> {
  const [row] = await db
    .select()
    .from(category)
    .where(and(eq(category.slug, slug), visibleCategoriesCondition(viewer)))
    .limit(1);

  if (!row) return null;

  const children = await db
    .select()
    .from(category)
    .where(and(eq(category.parentId, row.id), visibleCategoriesCondition(viewer)))
    .orderBy(asc(category.position));

  return {
    id: row.id,
    parentId: row.parentId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    color: row.color,
    icon: row.icon,
    mode: row.mode,
    view: row.view,
    isArchived: row.isArchived,
    minRoleRead: row.minRoleRead,
    minRoleCreateTopic: row.minRoleCreateTopic,
    minRoleReply: row.minRoleReply,
    topicsCount: row.topicsCount,
    postsCount: row.postsCount,
    lastPostAt: row.lastPostAt,
    children: children.map((child) => ({
      id: child.id,
      parentId: child.parentId,
      slug: child.slug,
      name: child.name,
      description: child.description,
      color: child.color,
      icon: child.icon,
      mode: child.mode,
      view: child.view,
      isArchived: child.isArchived,
      minRoleRead: child.minRoleRead,
      minRoleCreateTopic: child.minRoleCreateTopic,
      minRoleReply: child.minRoleReply,
      topicsCount: child.topicsCount,
      postsCount: child.postsCount,
      lastPostAt: child.lastPostAt,
      children: []
    }))
  };
}

/**
 * Что участник вправе видеть в лентах: опубликованное, своё собственное на
 * премодерации и — для модератора — скрытое. Условие применяется в том же
 * запросе, что и выборка, иначе пагинация начинает врать.
 */
function visibleContentCondition(viewer: Viewer, table: typeof topic | typeof post): SQL {
  const published = and(eq(table.state, "visible"), eq(table.moderationState, "approved")) as SQL;

  if (viewer.role === "moderator" || viewer.role === "admin") {
    return ne(table.state, "deleted") as SQL;
  }

  if (!viewer.user) return published;

  return or(published, and(eq(table.authorId, viewer.user.id), ne(table.state, "deleted"))) as SQL;
}

export type TopicListItem = {
  id: string;
  slug: string;
  title: string;
  isPinned: boolean;
  isLocked: boolean;
  isSolved: boolean;
  state: "visible" | "hidden" | "deleted";
  moderationState: "approved" | "pending" | "rejected";
  postsCount: number;
  viewsCount: number;
  createdAt: Date;
  lastPostAt: Date;
  /** Обложка для галерейного вида. */
  coverUrl: string | null;
  category: { id: string; slug: string; name: string; color: string | null };
  author: { id: string | null; username: string | null; name: string | null; image: string | null };
  lastPoster: { username: string | null; name: string | null; image: string | null };
  tags: { slug: string; name: string; color: string | null }[];
  /** Сколько сообщений появилось после последнего визита. null — участник не читал. */
  unreadCount: number | null;
};

export type TopicListOptions = {
  categoryId?: string;
  /** Включая подкатегории — для страницы родительской категории. */
  categoryIds?: string[];
  tagSlug?: string;
  authorId?: string;
  page?: number;
  perPage?: number;
  sort?: "recent" | "new" | "top";
  onlyUnread?: boolean;
};

export async function listTopics(
  viewer: Viewer,
  options: TopicListOptions = {}
): Promise<{ items: TopicListItem[]; total: number; page: number; pageCount: number }> {
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? TOPICS_PER_PAGE;

  const conditions: SQL[] = [visibleContentCondition(viewer, topic)];

  if (options.categoryIds?.length) {
    conditions.push(inArray(topic.categoryId, options.categoryIds));
  } else if (options.categoryId) {
    conditions.push(eq(topic.categoryId, options.categoryId));
  }

  if (options.authorId) conditions.push(eq(topic.authorId, options.authorId));

  if (options.tagSlug) {
    conditions.push(
      sql`exists (
        select 1 from ${topicTag}
        join ${tag} on ${tag.id} = ${topicTag.tagId}
        where ${topicTag.topicId} = ${topic.id} and ${tag.slug} = ${options.tagSlug}
      )`
    );
  }

  // Категории, закрытые для этой роли, не должны протекать даже по прямой ссылке.
  conditions.push(
    sql`exists (
      select 1 from ${category}
      where ${category.id} = ${topic.categoryId}
        and (${visibleCategoriesCondition(viewer)})
    )`
  );

  const where = and(...conditions);

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(topic)
    .where(where);

  const order =
    options.sort === "new"
      ? [desc(topic.isPinned), desc(topic.createdAt)]
      : options.sort === "top"
        ? [desc(topic.isPinned), desc(topic.reactionsCount), desc(topic.bumpedAt)]
        : [desc(topic.isPinned), desc(topic.bumpedAt)];

  const authorTable = user;

  const rows = await db
    .select({
      id: topic.id,
      slug: topic.slug,
      title: topic.title,
      isPinned: topic.isPinned,
      isLocked: topic.isLocked,
      solutionPostId: topic.solutionPostId,
      state: topic.state,
      moderationState: topic.moderationState,
      postsCount: topic.postsCount,
      viewsCount: topic.viewsCount,
      createdAt: topic.createdAt,
      lastPostAt: topic.lastPostAt,
      coverUrl: topic.coverUrl,
      categoryId: category.id,
      categorySlug: category.slug,
      categoryName: category.name,
      categoryColor: category.color,
      authorId: authorTable.id,
      authorUsername: authorTable.username,
      authorName: authorTable.name,
      authorImage: authorTable.image,
      lastReadPosition: topicReadState.lastReadPosition
    })
    .from(topic)
    .innerJoin(category, eq(category.id, topic.categoryId))
    .leftJoin(authorTable, eq(authorTable.id, topic.authorId))
    .leftJoin(
      topicReadState,
      and(eq(topicReadState.topicId, topic.id), eq(topicReadState.userId, viewer.user?.id ?? ""))
    )
    .where(where)
    .orderBy(...order)
    .limit(perPage)
    .offset((page - 1) * perPage);

  const topicIds = rows.map((row) => row.id);
  const tagRows = topicIds.length
    ? await db
        .select({
          topicId: topicTag.topicId,
          slug: tag.slug,
          name: tag.name,
          color: tag.color
        })
        .from(topicTag)
        .innerJoin(tag, eq(tag.id, topicTag.tagId))
        .where(inArray(topicTag.topicId, topicIds))
    : [];

  const tagsByTopic = new Map<string, { slug: string; name: string; color: string | null }[]>();
  for (const row of tagRows) {
    const list = tagsByTopic.get(row.topicId) ?? [];
    list.push({ slug: row.slug, name: row.name, color: row.color });
    tagsByTopic.set(row.topicId, list);
  }

  const items: TopicListItem[] = rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    isPinned: row.isPinned,
    isLocked: row.isLocked,
    isSolved: Boolean(row.solutionPostId),
    state: row.state,
    moderationState: row.moderationState,
    postsCount: row.postsCount,
    viewsCount: row.viewsCount,
    createdAt: row.createdAt,
    lastPostAt: row.lastPostAt,
    coverUrl: row.coverUrl,
    category: {
      id: row.categoryId,
      slug: row.categorySlug,
      name: row.categoryName,
      color: row.categoryColor
    },
    author: {
      id: row.authorId,
      username: row.authorUsername,
      name: row.authorName,
      image: row.authorImage
    },
    lastPoster: { username: null, name: null, image: null },
    tags: tagsByTopic.get(row.id) ?? [],
    unreadCount: viewer.user ? Math.max(0, row.postsCount - (row.lastReadPosition ?? 0)) : null
  }));

  const filtered = options.onlyUnread ? items.filter((item) => (item.unreadCount ?? 0) > 0) : items;

  return {
    items: filtered,
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / perPage))
  };
}

export type TopicDetail = {
  id: string;
  slug: string;
  title: string;
  authorId: string | null;
  categoryId: string;
  isPinned: boolean;
  isLocked: boolean;
  state: "visible" | "hidden" | "deleted";
  moderationState: "approved" | "pending" | "rejected";
  solutionPostId: string | null;
  postsCount: number;
  viewsCount: number;
  createdAt: Date;
  category: CategorySummary;
  tags: { slug: string; name: string; color: string | null }[];
};

export async function getTopicBySlug(viewer: Viewer, slug: string): Promise<TopicDetail | null> {
  const [row] = await db
    .select()
    .from(topic)
    .where(and(eq(topic.slug, slug), visibleContentCondition(viewer, topic)))
    .limit(1);

  if (!row) return null;

  const categoryRow = await getCategoryById(viewer, row.categoryId);
  if (!categoryRow) return null;

  const tagRows = await db
    .select({ slug: tag.slug, name: tag.name, color: tag.color })
    .from(topicTag)
    .innerJoin(tag, eq(tag.id, topicTag.tagId))
    .where(eq(topicTag.topicId, row.id));

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    authorId: row.authorId,
    categoryId: row.categoryId,
    isPinned: row.isPinned,
    isLocked: row.isLocked,
    state: row.state,
    moderationState: row.moderationState,
    solutionPostId: row.solutionPostId,
    postsCount: row.postsCount,
    viewsCount: row.viewsCount,
    createdAt: row.createdAt,
    category: categoryRow,
    tags: tagRows
  };
}

async function getCategoryById(viewer: Viewer, id: string): Promise<CategorySummary | null> {
  const [row] = await db
    .select()
    .from(category)
    .where(
      and(
        eq(category.id, id),
        isModeratorOf(viewer, id) ? sql`true` : visibleCategoriesCondition(viewer)
      )
    )
    .limit(1);

  if (!row) return null;

  return {
    id: row.id,
    parentId: row.parentId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    color: row.color,
    icon: row.icon,
    mode: row.mode,
    view: row.view,
    isArchived: row.isArchived,
    minRoleRead: row.minRoleRead,
    minRoleCreateTopic: row.minRoleCreateTopic,
    minRoleReply: row.minRoleReply,
    topicsCount: row.topicsCount,
    postsCount: row.postsCount,
    lastPostAt: row.lastPostAt,
    children: []
  };
}

export type PostView = {
  id: string;
  position: number;
  bodyHtml: string;
  bodyMarkdown: string;
  state: "visible" | "hidden" | "deleted";
  moderationState: "approved" | "pending" | "rejected";
  createdAt: Date;
  editedAt: Date | null;
  editCount: number;
  reactionsCount: number;
  replyToPostId: string | null;
  author: {
    id: string | null;
    username: string | null;
    name: string | null;
    image: string | null;
    role: Role | null;
    reputation: number | null;
    signature: string | null;
    createdAt: Date | null;
  };
};

export async function listPosts(
  viewer: Viewer,
  topicId: string,
  page = 1,
  perPage = POSTS_PER_PAGE
): Promise<{ items: PostView[]; total: number; page: number; pageCount: number }> {
  const where = and(eq(post.topicId, topicId), visibleContentCondition(viewer, post));

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(post)
    .where(where);

  const rows = await db
    .select({
      id: post.id,
      position: post.position,
      bodyHtml: post.bodyHtml,
      bodyMarkdown: post.bodyMarkdown,
      state: post.state,
      moderationState: post.moderationState,
      createdAt: post.createdAt,
      editedAt: post.editedAt,
      editCount: post.editCount,
      reactionsCount: post.reactionsCount,
      replyToPostId: post.replyToPostId,
      authorId: user.id,
      authorUsername: user.username,
      authorName: user.name,
      authorImage: user.image,
      authorRole: user.role,
      authorReputation: user.reputation,
      authorSignature: user.signature,
      authorCreatedAt: user.createdAt
    })
    .from(post)
    .leftJoin(user, eq(user.id, post.authorId))
    .where(where)
    .orderBy(asc(post.position))
    .limit(perPage)
    .offset((page - 1) * perPage);

  return {
    items: rows.map((row) => ({
      id: row.id,
      position: row.position,
      bodyHtml: row.bodyHtml,
      bodyMarkdown: row.bodyMarkdown,
      state: row.state,
      moderationState: row.moderationState,
      createdAt: row.createdAt,
      editedAt: row.editedAt,
      editCount: row.editCount,
      reactionsCount: row.reactionsCount,
      replyToPostId: row.replyToPostId,
      author: {
        id: row.authorId,
        username: row.authorUsername,
        name: row.authorName,
        image: row.authorImage,
        role: row.authorRole,
        reputation: row.authorReputation,
        signature: row.authorSignature,
        createdAt: row.authorCreatedAt
      }
    })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / perPage))
  };
}

/** Тег по слагу: страница тега берёт отсюда написание, которое видит участник. */
export async function getTagBySlug(slug: string) {
  const [row] = await db
    .select({
      slug: tag.slug,
      name: tag.name,
      color: tag.color,
      description: tag.description,
      topicsCount: tag.topicsCount
    })
    .from(tag)
    .where(eq(tag.slug, slug))
    .limit(1);

  return row ?? null;
}

/** Все теги с числом тем — для страницы тегов и подсказок в редакторе. */
export async function listTags(limit = 200) {
  return db
    .select({
      slug: tag.slug,
      name: tag.name,
      color: tag.color,
      description: tag.description,
      topicsCount: tag.topicsCount
    })
    .from(tag)
    .orderBy(desc(tag.topicsCount))
    .limit(limit);
}
