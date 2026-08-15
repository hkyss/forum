import { SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { TimeAgo } from "@/components/forum/time-ago";
import { PageHeading } from "@/components/forum/page-heading";
import { Pagination } from "@/components/forum/pagination";
import { EmptyState } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { search } from "@/lib/forum/search";
import { requireForumAccess } from "@/lib/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("search") };
}

export default async function SearchPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { q = "", page: pageParam } = await searchParams;
  const [viewer, t, nav, common] = await Promise.all([
    requireForumAccess(),
    getTranslations("search"),
    getTranslations("nav"),
    getTranslations("common")
  ]);
  const page = Math.max(1, Number(pageParam ?? 1) || 1);

  const results = q.trim().length >= 2 ? await search(viewer, q, { page }) : null;

  return (
    <div className="space-y-6">
      <PageHeading title={nav("search")} />

      <form action="/search" method="get">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            name="q"
            defaultValue={q}
            autoFocus
            placeholder={t("placeholder")}
            className="pl-9"
            aria-label={t("queryLabel")}
          />
        </div>
      </form>

      {results === null ? (
        <EmptyState
          icon={<SearchIcon className="size-8" />}
          title={t("prompt")}
          description={t("promptHint")}
        />
      ) : results.items.length === 0 ? (
        <EmptyState title={t("nothingFound")} description={t("nothingFoundHint", { query: q })} />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t("matches")} <span className="tnum">{results.total}</span>
          </p>

          <div>
            {results.items.map((hit) => (
              <article key={`${hit.topicId}-${hit.position}`} className="group py-5">
                <Link
                  href={`/t/${hit.topicSlug}#post-${hit.position}`}
                  className="font-serif font-medium underline-offset-4 group-hover:underline"
                >
                  {hit.title}
                </Link>

                <p
                  className="mt-1.5 font-serif text-sm leading-relaxed text-muted-foreground [&_mark]:bg-warning/25 [&_mark]:text-foreground"
                  // Escaping happens in lib/forum/search: only <mark> tags around the matches
                  // survive inside this string.
                  dangerouslySetInnerHTML={{ __html: hit.snippet }}
                />

                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Link
                    href={`/c/${hit.categorySlug}`}
                    className="underline-offset-4 hover:text-foreground hover:underline"
                  >
                    {hit.categoryName}
                  </Link>
                  <span aria-hidden>·</span>
                  {hit.authorUsername ? (
                    <Link
                      href={`/u/${hit.authorUsername}`}
                      className="underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {hit.authorName}
                    </Link>
                  ) : (
                    <span>{common("deletedMember")}</span>
                  )}
                  <span aria-hidden>·</span>
                  <TimeAgo date={hit.createdAt} />
                </p>
              </article>
            ))}
          </div>

          <Pagination
            page={results.page}
            pageCount={results.pageCount}
            hrefFor={(value) => `/search?q=${encodeURIComponent(q)}&page=${value}`}
          />
        </>
      )}
    </div>
  );
}
