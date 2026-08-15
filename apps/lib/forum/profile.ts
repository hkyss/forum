import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { badge, post, topic, user, userBadge, type Role } from "../db/schema";
import { toPlainTextWithCode } from "../markdown";
import { visibleCategoriesCondition, type Viewer } from "../permissions";

export type Profile = {
  id: string;
  username: string;
  name: string;
  image: string | null;
  bio: string | null;
  website: string | null;
  location: string | null;
  role: Role;
  reputation: number;
  topicsCount: number;
  postsCount: number;
  solutionsCount: number;
  createdAt: Date;
  lastSeenAt: Date | null;
  banned: boolean;
  mutedUntil: Date | null;
  badges: {
    slug: string;
    name: string;
    description: string;
    icon: string | null;
    awardedAt: Date;
  }[];
};

export async function getProfile(username: string): Promise<Profile | null> {
  const [row] = await db
    .select()
    .from(user)
    .where(eq(sql`lower(${user.username})`, username.toLowerCase()))
    .limit(1);

  if (!row || row.deletedAt) return null;

  const badges = await db
    .select({
      slug: badge.slug,
      name: badge.name,
      description: badge.description,
      icon: badge.icon,
      awardedAt: userBadge.awardedAt
    })
    .from(userBadge)
    .innerJoin(badge, eq(badge.id, userBadge.badgeId))
    .where(eq(userBadge.userId, row.id))
    .orderBy(desc(userBadge.awardedAt));

  return {
    id: row.id,
    username: row.username,
    name: row.name,
    image: row.image,
    bio: row.bio,
    website: row.website,
    location: row.location,
    role: row.role,
    reputation: row.reputation,
    topicsCount: row.topicsCount,
    postsCount: row.postsCount,
    solutionsCount: row.solutionsCount,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt,
    banned: Boolean(row.banned),
    mutedUntil: row.mutedUntil,
    badges
  };
}

/** A member's latest posts — only from categories the viewer may read. */
export async function recentActivity(viewer: Viewer, userId: string, limit = 20) {
  const rows = await db
    .select({
      postId: post.id,
      position: post.position,
      createdAt: post.createdAt,
      // Wide enough that the preview is cut by the length the list asks for, after the markup
      // is gone, rather than by this window: a cut through the source leaves half a fence on
      // screen and ends a sentence without the ellipsis that would explain it.
      excerpt: sql<string>`left(${post.bodyMarkdown}, 600)`,
      topicTitle: topic.title,
      topicSlug: topic.slug
    })
    .from(post)
    .innerJoin(topic, eq(topic.id, post.topicId))
    .where(
      and(
        eq(post.authorId, userId),
        eq(post.state, "visible"),
        eq(post.moderationState, "approved"),
        eq(topic.state, "visible"),
        sql`exists (
          select 1 from categories
          where categories.id = ${topic.categoryId} and (${visibleCategoriesCondition(viewer)})
        )`
      )
    )
    .orderBy(desc(post.createdAt))
    .limit(limit);

  // An activity list shows the text, not its markup — but a post that is mostly code should
  // still say something in the list.
  return rows.map((row) => ({ ...row, excerpt: toPlainTextWithCode(row.excerpt) }));
}
