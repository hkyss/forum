import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CategoryCard } from "@/components/forum/category-card";
import { Pagination } from "@/components/forum/pagination";
import { TopicCard } from "@/components/forum/topic-card";
import { TopicRow } from "@/components/forum/topic-row";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { getCategoryBySlug, listTopics } from "@/lib/forum/queries";
import { canCreateTopic, getViewer } from "@/lib/permissions";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string; sort?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const viewer = await getViewer();
  const category = await getCategoryBySlug(viewer, slug);
  if (!category) return {};

  return {
    title: category.name,
    description: category.description ?? undefined,
    alternates: { canonical: `/c/${category.slug}` }
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { page: pageParam, sort } = await searchParams;
  const viewer = await getViewer();

  const category = await getCategoryBySlug(viewer, slug);
  if (!category) notFound();

  const page = Math.max(1, Number(pageParam ?? 1) || 1);

  // Родительская категория показывает и темы своих подкатегорий.
  const categoryIds = [category.id, ...category.children.map((child) => child.id)];

  const topics = await listTopics(viewer, {
    categoryIds,
    page,
    sort: sort === "new" || sort === "top" ? sort : "recent"
  });

  const mayPost = canCreateTopic(viewer, category);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <nav className="text-sm text-muted-foreground">
            <Link href="/" className="hover:text-foreground">
              Главная
            </Link>
            <span aria-hidden> / </span>
            <span>{category.name}</span>
          </nav>
          <h1 className="mt-1 text-xl font-semibold">{category.name}</h1>
          {category.description ? (
            <p className="mt-1 text-sm text-muted-foreground">{category.description}</p>
          ) : null}
        </div>

        {mayPost ? (
          <Button asChild>
            <Link href={`/new?category=${category.slug}`}>Новая тема</Link>
          </Button>
        ) : null}
      </header>

      {category.children.length ? (
        <section className="space-y-2">
          {category.children.map((child) => (
            <CategoryCard key={child.id} category={child} />
          ))}
        </section>
      ) : null}

      <nav className="flex gap-1 text-sm">
        {(
          [
            ["recent", "По активности"],
            ["new", "Новые"],
            ["top", "Обсуждаемые"]
          ] as const
        ).map(([value, label]) => (
          <Link
            key={value}
            href={`/c/${category.slug}${value === "recent" ? "" : `?sort=${value}`}`}
            className={`rounded-md px-2.5 py-1 ${
              (sort ?? "recent") === value
                ? "bg-muted font-medium"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {topics.items.length === 0 ? (
        <Card>
          <EmptyState
            title="В этой категории пока нет тем"
            description={mayPost ? "Создайте первую — она появится здесь сразу." : undefined}
            action={
              mayPost ? (
                <Button asChild size="sm">
                  <Link href={`/new?category=${category.slug}`}>Новая тема</Link>
                </Button>
              ) : null
            }
          />
        </Card>
      ) : category.view === "gallery" ? (
        /* Вид задаётся категорией, а не читателем: он часть её замысла. */
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {topics.items.map((topic) => (
            <TopicCard key={topic.id} topic={topic} />
          ))}
        </div>
      ) : (
        <Card className="divide-y divide-border">
          {topics.items.map((topic) => (
            <TopicRow key={topic.id} topic={topic} />
          ))}
        </Card>
      )}

      <Pagination
        page={topics.page}
        pageCount={topics.pageCount}
        hrefFor={(value) =>
          `/c/${category.slug}?${new URLSearchParams({
            ...(sort ? { sort } : {}),
            page: String(value)
          })}`
        }
      />
    </div>
  );
}
