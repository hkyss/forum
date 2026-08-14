import type { Metadata } from "next";
import Link from "next/link";
import { Card, EmptyState } from "@/components/ui/card";
import { listTags } from "@/lib/forum/queries";
import { formatCount } from "@/lib/utils";

export const metadata: Metadata = { title: "Теги" };

export default async function TagsPage() {
  const tags = await listTags();

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">Теги</h1>

      {tags.length === 0 ? (
        <Card>
          <EmptyState
            title="Тегов пока нет"
            description="Теги появляются сами, когда их указывают при создании темы."
          />
        </Card>
      ) : (
        <div className="flex flex-wrap gap-2">
          {tags.map((tag) => (
            <Link
              key={tag.slug}
              href={`/tags/${tag.slug}`}
              className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
            >
              <span className="font-medium">{tag.name}</span>
              <span className="ml-2 text-xs text-muted-foreground">
                {formatCount(tag.topicsCount, ["тема", "темы", "тем"])}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
