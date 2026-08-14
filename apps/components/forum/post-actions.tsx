"use client";

import { Bookmark, CheckCircle2, Flag, Quote, SmilePlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  markSolutionAction,
  toggleBookmarkAction,
  toggleReactionAction
} from "@/app/actions/interactions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const REACTIONS = [
  { kind: "like", emoji: "👍", title: "Нравится" },
  { kind: "heart", emoji: "❤️", title: "Сердце" },
  { kind: "laugh", emoji: "😄", title: "Смешно" },
  { kind: "tada", emoji: "🎉", title: "Праздник" },
  { kind: "confused", emoji: "😕", title: "Непонятно" },
  { kind: "eyes", emoji: "👀", title: "Слежу" }
] as const;

type Kind = (typeof REACTIONS)[number]["kind"];

export function PostActions({
  postId,
  topicSlug,
  counts,
  mine,
  bookmarked,
  canReply,
  canMarkSolution,
  isSolution,
  onQuote
}: {
  postId: string;
  topicSlug: string;
  counts: { kind: Kind; count: number }[];
  mine: Kind[];
  bookmarked: boolean;
  canReply: boolean;
  canMarkSolution: boolean;
  isSolution: boolean;
  onQuote?: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [reactions, setReactions] = useState(counts);
  const [own, setOwn] = useState<Kind[]>(mine);
  const [saved, setSaved] = useState(bookmarked);

  function react(kind: Kind) {
    // Оптимистично: реакция — самое частое действие на форуме, и ждать
    // круговой рейс ради смены цвета кнопки незачем.
    const active = own.includes(kind);
    setOwn(active ? own.filter((value) => value !== kind) : [...own, kind]);
    setReactions((current) => {
      const next = current.map((item) =>
        item.kind === kind ? { ...item, count: item.count + (active ? -1 : 1) } : item
      );
      return current.some((item) => item.kind === kind)
        ? next.filter((item) => item.count > 0)
        : [...next, { kind, count: 1 }];
    });

    startTransition(async () => {
      const result = await toggleReactionAction({ postId, kind, topicSlug });
      if (!result.ok) {
        toast.error(result.error);
        setOwn(mine);
        setReactions(counts);
      }
    });
  }

  function bookmarkToggle() {
    setSaved((value) => !value);
    startTransition(async () => {
      const result = await toggleBookmarkAction({ postId, path: `/t/${topicSlug}` });
      if (!result.ok) {
        toast.error(result.error);
        setSaved(bookmarked);
        return;
      }
      toast.success(result.bookmarked ? "Добавлено в закладки" : "Убрано из закладок");
    });
  }

  function solution() {
    startTransition(async () => {
      const result = await markSolutionAction({ postId, topicSlug });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.solved ? "Отмечено решением" : "Отметка снята");
      router.refresh();
    });
  }

  return (
    <>
      {reactions
        .filter((item) => item.count > 0)
        .map((item) => {
          const meta = REACTIONS.find((r) => r.kind === item.kind);
          return (
            <button
              key={item.kind}
              type="button"
              onClick={() => react(item.kind)}
              disabled={pending}
              title={meta?.title}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs",
                own.includes(item.kind)
                  ? "border-primary bg-accent text-accent-foreground"
                  : "border-border hover:bg-muted"
              )}
            >
              <span>{meta?.emoji}</span>
              {item.count}
            </button>
          );
        })}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-7" aria-label="Поставить реакцию">
            <SmilePlus />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="flex min-w-0 gap-0.5 p-1">
          {REACTIONS.map((item) => (
            <button
              key={item.kind}
              type="button"
              title={item.title}
              onClick={() => react(item.kind)}
              className="rounded-sm px-1.5 py-1 text-base hover:bg-muted"
            >
              {item.emoji}
            </button>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {canReply && onQuote ? (
        <Button variant="ghost" size="sm" className="h-7" onClick={onQuote}>
          <Quote /> Цитировать
        </Button>
      ) : null}

      <Button
        variant="ghost"
        size="icon"
        className={cn("size-7", saved && "text-primary")}
        onClick={bookmarkToggle}
        aria-label={saved ? "Убрать из закладок" : "В закладки"}
      >
        <Bookmark />
      </Button>

      {canMarkSolution ? (
        <Button
          variant="ghost"
          size="sm"
          className={cn("h-7", isSolution && "text-success")}
          onClick={solution}
          disabled={pending}
        >
          <CheckCircle2 /> {isSolution ? "Снять решение" : "Решение"}
        </Button>
      ) : null}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="ml-auto size-7" aria-label="Ещё">
            <Flag />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <a href={`/report?target=post&id=${postId}`}>Пожаловаться</a>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
