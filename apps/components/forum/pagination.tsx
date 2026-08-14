import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Постраничная навигация ссылками, а не кнопками: страница темы обязана
 * открываться по прямому адресу и индексироваться поисковыми системами.
 */
export function Pagination({
  page,
  pageCount,
  hrefFor,
  className
}: {
  page: number;
  pageCount: number;
  hrefFor: (page: number) => string;
  className?: string;
}) {
  if (pageCount <= 1) return null;

  const pages = pageNumbers(page, pageCount);

  return (
    <nav
      className={cn("flex items-center justify-center gap-1 py-4", className)}
      aria-label="Страницы"
    >
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} className={itemClass(false)} rel="prev">
          ←
        </Link>
      ) : null}

      {pages.map((value, index) =>
        value === null ? (
          <span key={`gap-${index}`} className="px-2 text-muted-foreground">
            …
          </span>
        ) : (
          <Link
            key={value}
            href={hrefFor(value)}
            aria-current={value === page ? "page" : undefined}
            className={itemClass(value === page)}
          >
            {value}
          </Link>
        )
      )}

      {page < pageCount ? (
        <Link href={hrefFor(page + 1)} className={itemClass(false)} rel="next">
          →
        </Link>
      ) : null}
    </nav>
  );
}

function itemClass(active: boolean): string {
  return cn(
    "inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-sm",
    active ? "bg-primary text-primary-foreground" : "hover:bg-muted"
  );
}

/** Первая, последняя, текущая и по одной соседней; остальное — многоточие. */
function pageNumbers(page: number, pageCount: number): (number | null)[] {
  const shown = new Set([1, pageCount, page, page - 1, page + 1]);
  const result: (number | null)[] = [];
  let previous = 0;

  for (let value = 1; value <= pageCount; value += 1) {
    if (!shown.has(value)) continue;
    if (previous && value - previous > 1) result.push(null);
    result.push(value);
    previous = value;
  }

  return result;
}
