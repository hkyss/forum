import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CategoryCard } from "@/components/forum/category-card";
import { Pagination } from "@/components/forum/pagination";
import { SectionHeading } from "@/components/forum/section-heading";
import { TopicCard } from "@/components/forum/topic-card";
import { TopicRow } from "@/components/forum/topic-row";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/card";
import { getCategoryBySlug, listTopics } from "@/lib/forum/queries";
import { canCreateTopic, getViewer } from "@/lib/permissions";
import { cn } from "@/lib/utils";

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
  const [t, nav, cat] = await Promise.all([
    getTranslations("forum"),
    getTranslations("nav"),
    getTranslations("category")
  ]);

  const category = await getCategoryBySlug(viewer, slug);
  if (!category) notFound();

  const page = Math.max(1, Number(pageParam ?? 1) || 1);

  // A parent category shows the topics of its children too.
  const categoryIds = [category.id, ...category.children.map((child) => child.id)];

  const topics = await listTopics(viewer, {
    categoryIds,
    page,
    sort: sort === "new" || sort === "top" ? sort : "recent"
  });

  const mayPost = canCreateTopic(viewer, category);
  const active = sort === "new" || sort === "top" ? sort : "recent";

  const sorts = [
    ["recent", cat("sortRecent")],
    ["new", cat("sortNew")],
    ["top", cat("sortTop")]
  ] as const;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-5">
        <div>
          <nav className="text-xs text-muted-foreground">
            <Link href="/" className="underline-offset-4 hover:text-foreground hover:underline">
              {nav("home")}
            </Link>
            <span aria-hidden> / </span>
            <span>{category.name}</span>
          </nav>
          <h1 className="mt-2 font-serif text-2xl leading-tight font-semibold tracking-tight">
            {category.name}
          </h1>
          {category.description ? (
            <p className="mt-1.5 max-w-measure font-serif text-sm leading-relaxed text-muted-foreground">
              {category.description}
            </p>
          ) : null}
        </div>

        {mayPost ? (
          <Button asChild>
            <Link href={`/new?category=${category.slug}`}>{t("newTopic")}</Link>
          </Button>
        ) : null}
      </header>

      {category.children.length ? (
        <section>
          <SectionHeading title={cat("subcategories")} />
          <div>
            {category.children.map((child) => (
              <CategoryCard key={child.id} category={child} />
            ))}
          </div>
        </section>
      ) : null}

      <nav className="flex gap-4 border-b border-border pb-3 text-sm">
        {sorts.map(([value, label]) => (
          <Link
            key={value}
            href={`/c/${category.slug}${value === "recent" ? "" : `?sort=${value}`}`}
            className={cn(
              "underline-offset-4 hover:underline",
              active === value ? "font-medium text-foreground underline" : "text-muted-foreground"
            )}
          >
            {label}
          </Link>
        ))}
      </nav>

      {topics.items.length === 0 ? (
        <EmptyState
          title={t("emptyCategory")}
          description={mayPost ? t("emptyCategoryHint") : undefined}
          action={
            mayPost ? (
              <Button asChild size="sm">
                <Link href={`/new?category=${category.slug}`}>{t("newTopic")}</Link>
              </Button>
            ) : null
          }
        />
      ) : category.view === "gallery" ? (
        /* The view belongs to the category, not to the reader: it is part of what the
           category is for. See ADR 0004. */
        <div className="grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
          {topics.items.map((topic) => (
            <TopicCard key={topic.id} topic={topic} />
          ))}
        </div>
      ) : (
        <div>
          {topics.items.map((topic) => (
            <TopicRow key={topic.id} topic={topic} />
          ))}
        </div>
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
