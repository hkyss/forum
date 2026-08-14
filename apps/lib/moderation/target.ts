import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { category, post, topic, user, type reportTargetEnum } from "../db/schema";
import type { ReportTargetType } from "./labels";
import { toPlainText } from "../markdown";
import { visibleCategoriesCondition, type Viewer } from "../permissions";

export type { ReportTargetType };

/** Страховка от расхождения: подписи и схема обязаны знать одни и те же виды. */
type EnumMatchesLabels = (typeof reportTargetEnum.enumValues)[number] extends ReportTargetType
  ? ReportTargetType extends (typeof reportTargetEnum.enumValues)[number]
    ? true
    : never
  : never;
const _typesAgree: EnumMatchesLabels = true;
void _typesAgree;

export type TargetPreview = {
  type: ReportTargetType;
  id: string;
  /** Заголовок того, на что жалуются: тема, имя участника. */
  title: string;
  /** Отрывок содержимого — чтобы модератор и жалобщик видели одно и то же. */
  excerpt: string | null;
  /** Куда посмотреть глазами. */
  href: string | null;
};

/**
 * Что именно обжалуется. Заодно это проверка права: жаловаться можно только на
 * то, что видно самому жалобщику, иначе форма превращается в способ узнать,
 * существует ли сообщение в закрытом разделе.
 */
export async function describeTarget(
  viewer: Viewer,
  type: ReportTargetType,
  id: string
): Promise<TargetPreview | null> {
  if (type === "post") {
    const [row] = await db
      .select({
        id: post.id,
        position: post.position,
        body: post.bodyMarkdown,
        topicTitle: topic.title,
        topicSlug: topic.slug
      })
      .from(post)
      .innerJoin(topic, eq(topic.id, post.topicId))
      .innerJoin(category, eq(category.id, topic.categoryId))
      .where(and(eq(post.id, id), eq(post.state, "visible"), visibleCategoriesCondition(viewer)))
      .limit(1);

    if (!row) return null;

    return {
      type,
      id: row.id,
      title: row.topicTitle,
      excerpt: toPlainText(row.body).slice(0, 300),
      href: `/t/${row.topicSlug}#post-${row.position}`
    };
  }

  if (type === "topic") {
    const [row] = await db
      .select({ id: topic.id, title: topic.title, slug: topic.slug })
      .from(topic)
      .innerJoin(category, eq(category.id, topic.categoryId))
      .where(and(eq(topic.id, id), eq(topic.state, "visible"), visibleCategoriesCondition(viewer)))
      .limit(1);

    if (!row) return null;

    return { type, id: row.id, title: row.title, excerpt: null, href: `/t/${row.slug}` };
  }

  if (type === "user") {
    const [row] = await db
      .select({ id: user.id, name: user.name, username: user.username, bio: user.bio })
      .from(user)
      .where(eq(user.id, id))
      .limit(1);

    if (!row) return null;

    return {
      type,
      id: row.id,
      title: `${row.name} (@${row.username})`,
      excerpt: row.bio,
      href: `/u/${row.username}`
    };
  }

  // Личное сообщение видно только участникам диалога; жалоба на него подаётся
  // из самого диалога, где право уже проверено.
  return null;
}
