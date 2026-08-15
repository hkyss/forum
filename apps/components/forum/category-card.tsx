import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Count } from "@/components/forum/count";
import { TimeAgo } from "@/components/forum/time-ago";
import { Badge } from "@/components/ui/card";
import type { CategorySummary } from "@/lib/forum/queries";

export async function CategoryCard({ category }: { category: CategorySummary }) {
  const t = await getTranslations("category");

  return (
    <article className="flex items-start gap-3.5 py-5">
      {/* The one place colour is allowed: it belongs to the community, not the engine. */}
      <span
        className="mt-2 size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: category.color ?? "var(--muted-foreground)" }}
        aria-hidden
      />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <Link
            href={`/c/${category.slug}`}
            className="font-serif text-[1.0625rem] font-semibold underline-offset-4 hover:underline"
          >
            {category.name}
          </Link>
          {/* A badge marks an exception, not an attribute. That a category is question-and-answer
              or a gallery is apparent the moment it opens; that it is closed or archived is not,
              and a reader has to know before spending a click. */}
          {category.minRoleRead !== "guest" ? <Badge tone="outline">{t("private")}</Badge> : null}
          {category.isArchived ? <Badge tone="neutral">{t("archived")}</Badge> : null}
        </div>

        {category.description ? (
          <p className="mt-1 font-serif text-sm leading-relaxed text-muted-foreground">
            {category.description}
          </p>
        ) : null}

        {/* A phone has no room for the right-hand column, and dropping it took the size and
            the age of the category with it — the two things that say whether the section is
            worth opening. They come back here instead, under the description. */}
        <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground sm:hidden">
          <span>
            <Count kind="topics" count={category.topicsCount} />
          </span>
          {category.lastPostAt ? (
            <span>
              <span className="mr-1.5" aria-hidden>
                ·
              </span>
              <TimeAgo date={category.lastPostAt} />
            </span>
          ) : null}
        </div>

        {category.children.length ? (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {category.children.map((child) => (
              <Link
                key={child.id}
                href={`/c/${child.slug}`}
                className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                <span className="font-serif">{child.name}</span>
                <span className="tnum ml-1.5 text-xs">{child.topicsCount}</span>
              </Link>
            ))}
          </div>
        ) : null}
      </div>

      <div className="hidden shrink-0 text-right text-xs text-muted-foreground sm:block">
        <div>
          <Count kind="topics" count={category.topicsCount} />
        </div>
        {category.lastPostAt ? (
          <div className="mt-1">
            <TimeAgo date={category.lastPostAt} />
          </div>
        ) : null}
      </div>
    </article>
  );
}
