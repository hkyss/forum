import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Count } from "@/components/forum/count";
import { PageHeading } from "@/components/forum/page-heading";
import { EmptyState } from "@/components/ui/card";
import { listTags } from "@/lib/forum/queries";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("tags");
  return { title: t("title") };
}

export default async function TagsPage() {
  const [tags, t] = await Promise.all([listTags(), getTranslations("tags")]);

  return (
    <div className="space-y-6">
      <PageHeading title={t("title")} />

      {tags.length === 0 ? (
        <EmptyState title={t("empty")} description={t("emptyHint")} />
      ) : (
        <div className="flex flex-wrap gap-x-5 gap-y-3">
          {tags.map((tag) => (
            <Link
              key={tag.slug}
              href={`/tags/${tag.slug}`}
              className="group text-sm underline-offset-4"
            >
              <span className="font-serif font-medium group-hover:underline">{tag.name}</span>
              <span className="ml-2 text-xs text-muted-foreground">
                <Count kind="topics" count={tag.topicsCount} />
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
