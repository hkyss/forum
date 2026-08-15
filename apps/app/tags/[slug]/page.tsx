import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeading } from "@/components/forum/page-heading";
import { Pagination } from "@/components/forum/pagination";
import { TopicRow } from "@/components/forum/topic-row";
import { EmptyState } from "@/components/ui/card";
import { getTagBySlug, listTopics } from "@/lib/forum/queries";
import { decodeSlugParam } from "@/lib/forum/slug";
import { getViewer, requireForumAccess } from "@/lib/permissions";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = decodeSlugParam((await params).slug);
  const viewer = await getViewer();
  const [tag, t] = await Promise.all([getTagBySlug(viewer, slug), getTranslations("tags")]);

  return {
    title: t("withTag", { name: tag?.name ?? slug }),
    alternates: { canonical: `/tags/${encodeURIComponent(slug)}` }
  };
}

export default async function TagPage({ params, searchParams }: Props) {
  const slug = decodeSlugParam((await params).slug);
  const { page: pageParam } = await searchParams;
  const [viewer, t] = await Promise.all([requireForumAccess(), getTranslations("tags")]);
  const page = Math.max(1, Number(pageParam ?? 1) || 1);

  // A tag whose every topic sits behind a closed door is nothing to this reader.
  const tag = await getTagBySlug(viewer, slug);
  if (!tag) notFound();

  const topics = await listTopics(viewer, { tagSlug: tag.slug, page });
  const href = `/tags/${encodeURIComponent(tag.slug)}`;

  return (
    <div className="space-y-6">
      <PageHeading
        title={t("withTag", { name: tag.name })}
        description={tag.description ?? undefined}
      />

      <div>
        {topics.items.length === 0 ? (
          <EmptyState title={t("noTopics")} />
        ) : (
          topics.items.map((topic) => <TopicRow key={topic.id} topic={topic} showCategory />)
        )}
      </div>

      <Pagination
        page={topics.page}
        pageCount={topics.pageCount}
        hrefFor={(value) => `${href}?page=${value}`}
      />
    </div>
  );
}
