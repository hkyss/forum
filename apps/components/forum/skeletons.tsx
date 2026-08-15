import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * The outlines a page is drawn with while its data is on its way.
 *
 * Every shape here is measured against the component it stands in for — the same paddings,
 * the same avatar, a bar the height of the line it replaces. A skeleton that is a rough
 * approximation is worse than none: the page settles into a different shape the moment the
 * data lands, which is the very jump these are here to prevent.
 *
 * Titles are given varying widths, because a column of bars all ending at the same place
 * reads as a table rather than as a list of sentences. The widths come from a fixed cycle
 * rather than from a random number — the server and the browser have to draw the same page.
 */
const TITLE_WIDTHS = ["w-3/4", "w-1/2", "w-5/6", "w-2/3", "w-[70%]", "w-[55%]"];

function titleWidth(index: number): string {
  return TITLE_WIDTHS[index % TITLE_WIDTHS.length];
}

/** The rule-under-a-label that every list on the site starts with. */
export function SectionHeadingSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "mb-1 flex min-h-9 items-center justify-between gap-3 border-b border-border pb-3",
        className
      )}
    >
      <Skeleton className="h-3 w-28" />
    </div>
  );
}

/** The serif title of a page, over its rule. */
export function PageHeadingSkeleton({ withDescription }: { withDescription?: boolean }) {
  return (
    <div className="border-b border-border pb-5">
      <Skeleton className="h-7 w-64 max-w-full" />
      {withDescription ? <Skeleton className="mt-2.5 h-4 w-96 max-w-full" /> : null}
    </div>
  );
}

/** The row of orderings above a list. */
export function FilterNavSkeleton({ items = 3 }: { items?: number }) {
  const widths = ["w-16", "w-20", "w-14", "w-24"];

  return (
    <div className="flex flex-wrap gap-4 border-b border-border pb-3">
      {Array.from({ length: items }, (_, index) => (
        <Skeleton key={index} className={cn("h-4", widths[index % widths.length])} />
      ))}
    </div>
  );
}

/** One line of a topic list — see TopicRow, whose measurements these are. */
function TopicRowSkeleton({ index, compact }: { index: number; compact?: boolean }) {
  return (
    <div className={cn("flex items-start gap-3", compact ? "py-3.5" : "py-5")}>
      {compact ? null : (
        <>
          <Skeleton className="mt-0.5 hidden size-10 shrink-0 rounded-full sm:block" />
          {/* The marker column: empty in the real row more often than not, but it holds the
              titles in line, so the outline has to hold them in the same place. */}
          <span className="w-4 shrink-0" />
        </>
      )}

      <div className="min-w-0 flex-1">
        <Skeleton className={cn(compact ? "h-4" : "h-[1.0625rem]", titleWidth(index))} />
        <Skeleton className="mt-2.5 h-3 w-40 max-w-full" />
      </div>

      <Skeleton className="h-3 w-5 shrink-0" />
    </div>
  );
}

export function TopicListSkeleton({ rows = 8, compact }: { rows?: number; compact?: boolean }) {
  return (
    <div>
      {Array.from({ length: rows }, (_, index) => (
        <TopicRowSkeleton key={index} index={index} compact={compact} />
      ))}
    </div>
  );
}

/** One category — see CategoryCard. The dot keeps its place; its colour is not guessed at. */
function CategoryCardSkeleton({ index }: { index: number }) {
  return (
    <div className="flex items-start gap-3.5 py-5">
      <Skeleton className="mt-2 size-2.5 shrink-0 rounded-full" />

      <div className="min-w-0 flex-1">
        <Skeleton className={cn("h-[1.0625rem]", titleWidth(index))} />
        <Skeleton className="mt-2 h-4 w-full max-w-md" />
      </div>

      <div className="hidden shrink-0 flex-col items-end gap-1.5 sm:flex">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
  );
}

export function CategoryListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div>
      {Array.from({ length: rows }, (_, index) => (
        <CategoryCardSkeleton key={index} index={index} />
      ))}
    </div>
  );
}

/**
 * A post — see PostCard. The opening post is set apart there and it is set apart here: a
 * larger avatar, more lines of body, and the rule underneath it.
 */
function PostCardSkeleton({ isOpener }: { isOpener?: boolean }) {
  const lines = isOpener ? 5 : 3;

  return (
    <div className={cn("flex gap-3 sm:gap-4", isOpener ? "border-b border-border pb-7" : "py-5")}>
      <div className="flex w-10 shrink-0 justify-center">
        <Skeleton className={cn("rounded-full", isOpener ? "size-10" : "size-8")} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-24" />
        </div>

        <div className="mt-3 space-y-2">
          {Array.from({ length: lines }, (_, index) => (
            <Skeleton
              key={index}
              // The last line of a paragraph is short. Without that the block reads as a
              // rectangle of grey rather than as writing.
              className={cn("h-4", index === lines - 1 ? "w-2/5" : "w-full")}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function PostListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div>
      {Array.from({ length: rows }, (_, index) => (
        <PostCardSkeleton key={index} isOpener={index === 0} />
      ))}
    </div>
  );
}

/**
 * The fallback for a page whose shape the engine does not know in advance — a form, a
 * settings screen, an admin table. Deliberately vague: a heading and a block of lines is a
 * true statement about every page on the site, where an invented list of rows would not be.
 */
export function PageSkeleton({ lines = 6 }: { lines?: number }) {
  return (
    <div className="space-y-6">
      <PageHeadingSkeleton />

      <div className="space-y-3">
        {Array.from({ length: lines }, (_, index) => (
          <Skeleton key={index} className={cn("h-4", titleWidth(index))} />
        ))}
      </div>
    </div>
  );
}
