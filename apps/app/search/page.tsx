import { SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TimeAgo } from "@/components/forum/time-ago";
import { Pagination } from "@/components/forum/pagination";
import { Card, EmptyState } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { search } from "@/lib/forum/search";
import { getViewer } from "@/lib/permissions";

export const metadata: Metadata = { title: "Поиск" };

export default async function SearchPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { q = "", page: pageParam } = await searchParams;
  const viewer = await getViewer();
  const page = Math.max(1, Number(pageParam ?? 1) || 1);

  const results = q.trim().length >= 2 ? await search(viewer, q, { page }) : null;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">Поиск</h1>

      <form action="/search" method="get">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            name="q"
            defaultValue={q}
            autoFocus
            placeholder="Что ищем? Кавычки задают точную фразу, минус исключает слово"
            className="pl-9"
            aria-label="Поисковый запрос"
          />
        </div>
      </form>

      {results === null ? (
        <Card>
          <EmptyState
            icon={<SearchIcon className="size-8" />}
            title="Введите запрос"
            description="Ищем по заголовкам тем и тексту сообщений с учётом словоформ и опечаток."
          />
        </Card>
      ) : results.items.length === 0 ? (
        <Card>
          <EmptyState
            title="Ничего не нашлось"
            description={`По запросу «${q}» совпадений нет. Попробуйте другие слова.`}
          />
        </Card>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Найдено совпадений: {results.total}</p>

          <div className="space-y-2">
            {results.items.map((hit) => (
              <Card key={`${hit.topicId}-${hit.position}`} className="p-4">
                <Link
                  href={`/t/${hit.topicSlug}#post-${hit.position}`}
                  className="font-medium hover:text-primary"
                >
                  {hit.title}
                </Link>

                <p
                  className="mt-1 text-sm text-muted-foreground [&_mark]:bg-warning/30 [&_mark]:text-foreground"
                  // Экранирование сделано в lib/forum/search: внутри строки
                  // остаются только теги <mark> вокруг совпадений.
                  dangerouslySetInnerHTML={{ __html: hit.snippet }}
                />

                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Link href={`/c/${hit.categorySlug}`} className="hover:text-foreground">
                    {hit.categoryName}
                  </Link>
                  <span aria-hidden>·</span>
                  {hit.authorUsername ? (
                    <Link href={`/u/${hit.authorUsername}`} className="hover:text-foreground">
                      {hit.authorName}
                    </Link>
                  ) : (
                    <span>удалённый участник</span>
                  )}
                  <span aria-hidden>·</span>
                  <TimeAgo date={hit.createdAt} />
                </p>
              </Card>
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
