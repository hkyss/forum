"use client";

import { Merge, Scissors, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { mergeTopicsAction, splitTopicAction } from "@/app/actions/topic-moderation";
import { Button } from "@/components/ui/button";
import { Alert, Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { Checkbox, Field, Input } from "@/components/ui/input";
import { truncate } from "@/lib/utils";

export type SplitCandidate = { id: string; position: number; excerpt: string };

/**
 * Инструменты модератора над темой целиком. Живут отдельным блоком под лентой,
 * а не в меню каждого сообщения: объединение и разделение меняют тему целиком,
 * и промахнуться по ним мимоходом не должно быть легко.
 */
export function TopicTools({ topicId, posts }: { topicId: string; posts: SplitCandidate[] }) {
  return (
    <Card className="p-4">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <Wrench className="size-4" /> Модератору
      </h2>

      <div className="mt-3 flex flex-wrap gap-2">
        <MergeDialog topicId={topicId} />
        <SplitDialog topicId={topicId} posts={posts} />
      </div>
    </Card>
  );
}

function MergeDialog({ topicId }: { topicId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [targetSlug, setTargetSlug] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null);

    startTransition(async () => {
      const result = await mergeTopicsAction({
        sourceId: topicId,
        targetSlug: targetSlug.trim().replace(/^.*\/t\//, ""),
        reason: reason.trim() || undefined
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      toast.success(`Перенесено сообщений: ${result.moved}`);
      setOpen(false);
      router.push(`/t/${result.targetSlug}`);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Merge /> Влить в другую тему
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Влить тему в другую</DialogTitle>
          <DialogDescription>
            Все сообщения этой темы переедут в конец указанной. Эта тема останется по своему адресу
            и будет уводить туда же — ссылки на неё не сломаются.
          </DialogDescription>
        </DialogHeader>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="space-y-4">
          <Field
            label="Тема назначения"
            htmlFor="merge-target"
            hint="Адрес темы или его часть после /t/"
          >
            <Input
              id="merge-target"
              value={targetSlug}
              placeholder="kak-uskorit-zapros"
              onChange={(event) => setTargetSlug(event.target.value)}
            />
          </Field>

          <Field label="Причина" htmlFor="merge-reason" hint="Попадёт в журнал действий">
            <Input
              id="merge-reason"
              maxLength={200}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Отмена
          </Button>
          <Button onClick={submit} disabled={pending || !targetSlug.trim()}>
            {pending ? "Объединяем…" : "Влить"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SplitDialog({ topicId, posts }: { topicId: string; posts: SplitCandidate[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Первое сообщение содержит саму тему и вынесено быть не может.
  const candidates = posts.filter((item) => item.position > 1);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
    );
  }

  /** Самый частый случай: разговор ушёл в сторону начиная с какого-то места. */
  function selectFrom(position: number) {
    setSelected(candidates.filter((item) => item.position >= position).map((item) => item.id));
  }

  function submit() {
    setError(null);

    startTransition(async () => {
      const result = await splitTopicAction({
        sourceId: topicId,
        postIds: selected,
        title: title.trim()
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      toast.success(`Вынесено сообщений: ${result.moved}`);
      setOpen(false);
      router.push(`/t/${result.slug}`);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={candidates.length === 0}>
          <Scissors /> Вынести в новую тему
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Вынести сообщения в новую тему</DialogTitle>
          <DialogDescription>
            Выбранные сообщения переедут в новую тему. У оставшихся номера не изменятся, поэтому
            ссылки на них продолжат работать.
          </DialogDescription>
        </DialogHeader>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="space-y-4">
          <Field label="Заголовок новой темы" htmlFor="split-title">
            <Input
              id="split-title"
              maxLength={180}
              value={title}
              placeholder="О чём отделившийся разговор"
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">
              Сообщения {selected.length > 0 ? `(выбрано ${selected.length})` : ""}
            </legend>

            <div className="max-h-64 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {candidates.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-2 rounded-sm p-1.5 hover:bg-muted"
                >
                  <Checkbox
                    id={`split-${item.id}`}
                    checked={selected.includes(item.id)}
                    onCheckedChange={() => toggle(item.id)}
                    className="mt-0.5"
                  />

                  <label htmlFor={`split-${item.id}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="text-xs text-muted-foreground">№{item.position}</span>{" "}
                    <span className="text-sm">{truncate(item.excerpt, 90)}</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => selectFrom(item.position)}
                    className="shrink-0 text-xs text-muted-foreground hover:text-foreground"
                  >
                    и дальше
                  </button>
                </div>
              ))}
            </div>
          </fieldset>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Отмена
          </Button>
          <Button
            onClick={submit}
            disabled={pending || selected.length === 0 || title.trim().length < 3}
          >
            {pending ? "Выносим…" : "Вынести"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
