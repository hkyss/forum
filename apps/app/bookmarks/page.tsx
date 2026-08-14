import { Bookmark } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BookmarkRow } from "@/components/forum/bookmark-row";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { listBookmarks } from "@/lib/forum/bookmarks";
import { getViewer } from "@/lib/permissions";
import { formatCount } from "@/lib/utils";

export const metadata: Metadata = { title: "Закладки", robots: { index: false } };

export default async function BookmarksPage() {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/bookmarks");

  const items = await listBookmarks(viewer);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Закладки</h1>
        {items.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            {formatCount(items.length, ["сообщение", "сообщения", "сообщений"])}
          </p>
        ) : null}
      </div>

      {items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Bookmark className="size-8" />}
            title="Закладок пока нет"
            description="Нажмите на флажок под сообщением, чтобы вернуться к нему позже. Закладки видите только вы и уведомлений они не порождают."
            action={
              <Button asChild size="sm" variant="outline">
                <Link href="/latest">К обсуждениям</Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <BookmarkRow key={item.postId} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
