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

/** Enough of a category to name it and link to it. */
export type CategoryRef = { slug: string; name: string };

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
  /** The section this one sits in. Null at the top level, and null when the reader may not
      open the parent — a crumb never names a category that is closed to them. */
  parent: CategoryRef | null;
  children: CategorySummary[];
};

function toSummary(
  row: typeof category.$inferSelect,
  relations: { parent?: CategoryRef | null; children?: CategorySummary[] } = {}
): CategorySummary {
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
    parent: relations.parent ?? null,
    children: relations.children ?? []
  };
}

/** Read through the same visibility condition as everything else, so an unreadable parent
    simply has no crumb rather than leaking its name. */
async function getCategoryRef(viewer: Viewer, id: string): Promise<CategoryRef | null> {
  const [row] = await db
    .select({ slug: category.slug, name: category.name })
    .from(category)
    .where(and(eq(category.id, id), visibleCategoriesCondition(viewer)))
    .limit(1);

  return row ?? null;
}

/**
 * The tree of readable categories. The depth is exactly two levels, so assembling it is one
 * query and one grouping, with no recursion (see ADR 0002).
 */
export async function listCategories(viewer: Viewer): Promise<CategorySummary[]> {
  const rows = await db
    .select()
    .from(category)
    .where(visibleCategoriesCondition(viewer))
    .orderBy(asc(category.position), asc(category.name));

  const byId = new Map<string, CategorySummary>();
  for (const row of rows) byId.set(row.id, toSummary(row));

  const roots: CategorySummary[] = [];
  for (const summary of byId.values()) {
    const parent = summary.parentId ? byId.get(summary.parentId) : undefined;
    if (parent) {
      summary.parent = { slug: parent.slug, name: parent.name };
      parent.children.push(summary);
    } else roots.push(summary);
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

  const [parent, children] = await Promise.all([
    row.parentId ? getCategoryRef(viewer, row.parentId) : null,
    db
      .select()
      .from(category)
      .where(and(eq(category.parentId, row.id), visibleCategoriesCondition(viewer)))
      .orderBy(asc(category.position))
  ]);

  const self: CategoryRef = { slug: row.slug, name: row.name };

  return toSummary(row, {
    parent,
    children: children.map((child) => toSummary(child, { parent: self }))
  });
}

/**
 * What a member may see in feeds: what is published, their own posts awaiting review, and —
 * for a moderator — what is hidden. The condition is applied in the same query as the
 * selection, or pagination starts lying.
 */
function visibleContentCondition(viewer: Viewer, table: typeof topic | typeof post): SQL {
  const published = and(eq(table.state, "visible"), eq(table.moderationState, "approved")) as SQL;

  if (viewer.role === "moderator" || viewer.role === "admin") {
    return ne(table.state, "deleted") as SQL;
  }

  if (!viewer.user) return published;

  // `visible` rather than merely "not deleted": a post awaiting review still belongs to whoever
  // wrote it, but one a moderator hid has to leave the author's sight as well. Otherwise hiding
  // changes nothing for the one reader who is certain to come back and look at that post.
  const own = and(eq(table.authorId, viewer.user.id), eq(table.state, "visible")) as SQL;
  const moderated = moderatedContentCondition(viewer, table);

  return (moderated ? or(published, own, moderated) : or(published, own)) as SQL;
}

/**
 * The same view a global moderator has, narrowed to the categories a category moderator holds.
 * Without it they could hide a post and lose sight of it — the rights to act and the rights to
 * see have to end at the same line.
 *
 * Posts do not carry a category of their own, so they are matched through their topic. The
 * subquery is only built for someone who actually moderates something.
 */
function moderatedContentCondition(
  viewer: Viewer,
  table: typeof topic | typeof post
): SQL | undefined {
  if (viewer.moderatedCategoryIds.length === 0) return undefined;

  const inTheirCategories =
    table === topic
      ? inArray(topic.categoryId, viewer.moderatedCategoryIds)
      : inArray(
          post.topicId,
          db
            .select({ id: topic.id })
            .from(topic)
            .where(inArray(topic.categoryId, viewer.moderatedCategoryIds))
        );

  return and(ne(table.state, "deleted"), inTheirCategories) as SQL;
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
  /** The cover for the gallery view. */
  coverUrl: string | null;
  category: { id: string; slug: string; name: string; color: string | null };
  author: { id: string | null; username: string | null; name: string | null; image: string | null };
  lastPoster: { username: string | null; name: string | null; image: string | null };
  tags: { slug: string; name: string; color: string | null }[];
  /** How many posts appeared since the last visit. null means they have not read it. */
  unreadCount: number | null;
};

export type TopicListOptions = {
  categoryId?: string;
  /** Including child categories — for a parent category's page. */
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

  // Categories closed to this role must not leak even through a direct link.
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
        ? [desc(topic.isPinned), desc(topic.postsCount), desc(topic.bumpedAt)]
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
  /** Set when a moderator closed this topic as a repeat of another. */
  duplicateOf: { slug: string; title: string } | null;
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

  // Chains are collapsed when the mark is placed, so one lookup always reaches the original.
  const original = row.duplicateOfId
    ? ((
        await db
          .select({ slug: topic.slug, title: topic.title })
          .from(topic)
          .where(eq(topic.id, row.duplicateOfId))
          .limit(1)
      )[0] ?? null)
    : null;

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
    tags: tagRows,
    duplicateOf: original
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

  return toSummary(row, {
    parent: row.parentId ? await getCategoryRef(viewer, row.parentId) : null
  });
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

/**
 * Who wrote the posts that a page of replies answers, by post identifier.
 *
 * Only the name is needed. The link goes through `/p/<id>`, which finds the post wherever it
 * is now — it may well be on another page of the topic, or in another topic after a split.
 */
export async function replyParents(
  postIds: string[]
): Promise<Map<string, { name: string | null; username: string | null }>> {
  if (postIds.length === 0) return new Map();

  const rows = await db
    .select({ id: post.id, name: user.name, username: user.username })
    .from(post)
    .leftJoin(user, eq(user.id, post.authorId))
    .where(inArray(post.id, postIds));

  return new Map(rows.map((row) => [row.id, { name: row.name, username: row.username }]));
}

/**
 * A post as its author wrote it, for the quote button. Unlike the permalink, this hands out
 * the text itself, so the category has to be readable and the post visible to this viewer.
 */
export async function postToQuote(
  viewer: Viewer,
  postId: string
): Promise<{ body: string; author: string | null } | null> {
  const [row] = await db
    .select({ body: post.bodyMarkdown, author: user.name })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .innerJoin(category, eq(category.id, topic.categoryId))
    .leftJoin(user, eq(user.id, post.authorId))
    .where(
      and(
        eq(post.id, postId),
        visibleContentCondition(viewer, post),
        visibleContentCondition(viewer, topic),
        visibleCategoriesCondition(viewer)
      )
    )
    .limit(1);

  return row ?? null;
}

export type TagListItem = {
  slug: string;
  name: string;
  color: string | null;
  description: string | null;
  /** Topics behind the tag that this viewer can open, not the forum-wide total. */
  topicsCount: number;
};

/**
 * A tag exists for a viewer only through the topics they can reach.
 *
 * The denormalised `tags.topics_count` counts the whole forum, closed sections included, so it
 * is not a number a member may be shown: a tag used once in the staff room would announce both
 * that the section is being written in and what it is about. So the tag is reached through its
 * topics instead, under the same two gates as any feed — the category is readable, the topic is
 * visible — and the count is what those gates leave. A tag with nothing behind it for this
 * viewer produces no row at all, which is how it disappears from the list.
 *
 * The column itself stays: write.ts maintains it, and it is still the honest total. It is simply
 * not what a reader is told.
 */
function readableTags(viewer: Viewer, extra?: SQL) {
  return (
    db
      .select({
        slug: tag.slug,
        name: tag.name,
        color: tag.color,
        description: tag.description,
        topicsCount: sql<number>`count(*)::int`
      })
      .from(tag)
      .innerJoin(topicTag, eq(topicTag.tagId, tag.id))
      .innerJoin(topic, eq(topic.id, topicTag.topicId))
      .innerJoin(category, eq(category.id, topic.categoryId))
      .where(and(visibleContentCondition(viewer, topic), visibleCategoriesCondition(viewer), extra))
      // The primary key carries the rest of the tag's columns with it.
      .groupBy(tag.id)
  );
}

/**
 * A tag by slug: the tag page takes the spelling a member sees from here. Null for a tag that
 * lives only where this viewer may not look — the page 404s, exactly as it would for a tag that
 * was never used.
 */
export async function getTagBySlug(viewer: Viewer, slug: string): Promise<TagListItem | null> {
  const [row] = await readableTags(viewer, eq(tag.slug, slug)).limit(1);

  return row ?? null;
}

/** Every tag this viewer can reach, with the count they can reach — for the tags page. */
export async function listTags(viewer: Viewer, limit = 200): Promise<TagListItem[]> {
  return readableTags(viewer)
    .orderBy(desc(sql`count(*)`), asc(tag.name))
    .limit(limit);
}
