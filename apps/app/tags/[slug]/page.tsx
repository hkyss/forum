import type { Metadata } from "next";
import { Pagination } from "@/components/forum/pagination";
import { TopicRow } from "@/components/forum/topic-row";
import { Card, EmptyState } from "@/components/ui/card";
import { listTopics } from "@/lib/forum/queries";
import { getViewer } from "@/lib/permissions";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Тег ${slug}`, alternates: { canonical: `/tags/${slug}` } };
}

export default async function TagPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { page: pageParam } = await searchParams;
  const viewer = await getViewer();
  const page = Math.max(1, Number(pageParam ?? 1) || 1);

  const topics = await listTopics(viewer, { tagSlug: slug, page });

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">
        Тег <span className="text-primary">{slug}</span>
      </h1>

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
        hrefFor={(value) => `/tags/${slug}?page=${value}`}
      />
    </div>
  );
}
