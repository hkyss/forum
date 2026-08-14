import { MessagesSquare } from "lucide-react";
import Link from "next/link";
import { TimeAgo } from "@/components/forum/time-ago";
import { Badge, Card } from "@/components/ui/card";
import type { CategorySummary } from "@/lib/forum/queries";
import { formatCount } from "@/lib/utils";

export function CategoryCard({ category }: { category: CategorySummary }) {
  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <span
          className="mt-1.5 size-3 shrink-0 rounded-full"
          style={{ backgroundColor: category.color ?? "var(--muted-foreground)" }}
          aria-hidden
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/c/${category.slug}`} className="font-semibold hover:text-primary">
              {category.name}
            </Link>
            {category.mode === "qa" ? <Badge tone="primary">Вопрос-ответ</Badge> : null}
            {category.minRoleRead !== "guest" ? <Badge tone="outline">Закрытая</Badge> : null}
            {category.isArchived ? <Badge tone="neutral">В архиве</Badge> : null}
          </div>

          {category.description ? (
            <p className="mt-1 text-sm text-muted-foreground">{category.description}</p>
          ) : null}

          {category.children.length ? (
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
              {category.children.map((child) => (
                <Link
                  key={child.id}
                  href={`/c/${child.slug}`}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {child.name}
                  <span className="ml-1 text-xs">({child.topicsCount})</span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>

        <div className="hidden shrink-0 text-right text-xs text-muted-foreground sm:block">
          <div className="flex items-center justify-end gap-1">
            <MessagesSquare className="size-3.5" />
            {formatCount(category.topicsCount, ["тема", "темы", "тем"])}
          </div>
          {category.lastPostAt ? (
            <div className="mt-1">
              <TimeAgo date={category.lastPostAt} />
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
