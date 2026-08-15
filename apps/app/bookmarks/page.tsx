import { Bookmark } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BookmarkRow } from "@/components/forum/bookmark-row";
import { Count } from "@/components/forum/count";
import { PageHeading } from "@/components/forum/page-heading";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/card";
import { listBookmarks } from "@/lib/forum/bookmarks";
import { getViewer } from "@/lib/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("bookmarks");
  return { title: t("title"), robots: { index: false } };
}

export default async function BookmarksPage() {
  const [viewer, t] = await Promise.all([getViewer(), getTranslations("bookmarks")]);
  if (!viewer.user) redirect("/sign-in?next=/bookmarks");

  const items = await listBookmarks(viewer);

  return (
    <div className="space-y-6">
      <PageHeading
        title={t("title")}
        action={
          items.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              <Count kind="posts" count={items.length} />
            </p>
          ) : null
        }
      />

      {items.length === 0 ? (
        <EmptyState
          icon={<Bookmark className="size-8" />}
          title={t("empty")}
          description={t("emptyHint")}
          action={
            <Button asChild size="sm" variant="outline">
              <Link href="/latest">{t("toDiscussions")}</Link>
            </Button>
          }
        />
      ) : (
        /* Each row is already a card with a border of its own; a rule between them would be a
           second frame around the same edge. */
        <div className="space-y-3">
          {items.map((item) => (
            <BookmarkRow key={item.postId} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
