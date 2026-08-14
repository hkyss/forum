"use client";

import { BookmarkX, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setBookmarkNoteAction, toggleBookmarkAction } from "@/app/actions/interactions";
import { TimeAgo } from "@/components/forum/time-ago";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { BookmarkItem } from "@/lib/forum/bookmarks";
import { truncate } from "@/lib/utils";

export function BookmarkRow({ item }: { item: BookmarkItem }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState(item.note ?? "");
  const [editing, setEditing] = useState(false);
  const [removed, setRemoved] = useState(false);

  // Убранная закладка исчезает не сразу: пока строка на месте, действие можно
  // отменить, не вспоминая, что именно там было.
  if (removed) {
    return (
      <Card className="flex items-center justify-between gap-3 p-4 text-sm text-muted-foreground">
        <span>Закладка убрана</span>
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await toggleBookmarkAction({
                postId: item.postId,
                path: "/bookmarks"
              });
              if (result.ok) {
                setRemoved(false);
                router.refresh();
              }
            })
          }
        >
          Вернуть
        </Button>
      </Card>
    );
  }

  function remove() {
    startTransition(async () => {
      const result = await toggleBookmarkAction({ postId: item.postId, path: "/bookmarks" });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setRemoved(true);
    });
  }

  function saveNote() {
    startTransition(async () => {
      const result = await setBookmarkNoteAction({ postId: item.postId, note });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setEditing(false);
      router.refresh();
    });
  }

  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <Link
            href={`/t/${item.topicSlug}#post-${item.position}`}
            className="font-medium hover:text-primary"
          >
            {item.topicTitle}
          </Link>

          <p className="mt-1 text-sm text-muted-foreground">{truncate(item.excerpt, 180)}</p>

          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Link href={`/c/${item.categorySlug}`} className="hover:text-foreground">
              {item.categoryName}
            </Link>
            <span aria-hidden>·</span>
            {item.author.username ? (
              <Link href={`/u/${item.author.username}`} className="hover:text-foreground">
                {item.author.name}
              </Link>
            ) : (
              <span>удалённый участник</span>
            )}
            <span aria-hidden>·</span>
            <span>
              сохранено <TimeAgo date={item.createdAt} />
            </span>
          </p>

          {editing ? (
            <div className="mt-3 flex gap-2">
              <Input
                autoFocus
                maxLength={300}
                value={note}
                placeholder="Зачем сохранили — заметку видите только вы"
                onChange={(event) => setNote(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveNote();
                  if (event.key === "Escape") {
                    setNote(item.note ?? "");
                    setEditing(false);
                  }
                }}
              />
              <Button size="sm" onClick={saveNote} disabled={pending}>
                Сохранить
              </Button>
            </div>
          ) : note ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="mt-3 block w-full rounded-md bg-muted px-3 py-2 text-left text-sm hover:bg-accent"
            >
              {note}
            </button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 h-7 px-2"
              onClick={() => setEditing(true)}
            >
              <Pencil /> Добавить заметку
            </Button>
          )}
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Убрать из закладок"
          disabled={pending}
          onClick={remove}
        >
          <BookmarkX />
        </Button>
      </div>
    </Card>
  );
}
