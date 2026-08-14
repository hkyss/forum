import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pagination } from "@/components/forum/pagination";
import { TopicRow } from "@/components/forum/topic-row";
import { Card, EmptyState } from "@/components/ui/card";
import { getTagBySlug, listTopics } from "@/lib/forum/queries";
import { decodeSlugParam } from "@/lib/forum/slug";
import { getViewer } from "@/lib/permissions";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = decodeSlugParam((await params).slug);
  const tag = await getTagBySlug(slug);

  return {
    title: `Тег ${tag?.name ?? slug}`,
    alternates: { canonical: `/tags/${encodeURIComponent(slug)}` }
  };
}

export default async function TagPage({ params, searchParams }: Props) {
  const slug = decodeSlugParam((await params).slug);
  const { page: pageParam } = await searchParams;
  const viewer = await getViewer();
  const page = Math.max(1, Number(pageParam ?? 1) || 1);

  const tag = await getTagBySlug(slug);
  if (!tag) notFound();

  const topics = await listTopics(viewer, { tagSlug: tag.slug, page });
  const href = `/tags/${encodeURIComponent(tag.slug)}`;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">
        Тег <span className="text-primary">{tag.name}</span>
      </h1>

      {tag.description ? <p className="text-sm text-muted-foreground">{tag.description}</p> : null}

      <Card className="divide-y divide-border">
        {topics.items.length === 0 ? (
          <EmptyState title="С этим тегом тем пока нет" />
        ) : (
          topics.items.map((topic) => <TopicRow key={topic.id} topic={topic} showCategory />)
        )}
      </Card>

      <Pagination
        page={topics.page}
        pageCount={topics.pageCount}
        hrefFor={(value) => `${href}?page=${value}`}
      />
    </div>
  );
}
