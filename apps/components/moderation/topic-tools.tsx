"use client";

import { Copy, Merge, Scissors, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  clearDuplicateAction,
  markDuplicateAction,
  mergeTopicsAction,
  splitTopicAction
} from "@/app/actions/topic-moderation";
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
import { useServerError } from "@/components/server-error";

export type SplitCandidate = { id: string; position: number; excerpt: string };

/**
 * Moderator tools over a whole topic. They live in their own block under the feed rather
 * than in every post's menu: merging and splitting change the entire topic, and hitting one
 * by accident in passing should not be easy.
 */
export function TopicTools({
  topicId,
  posts,
  duplicateOf
}: {
  topicId: string;
  posts: SplitCandidate[];
  duplicateOf: { slug: string; title: string } | null;
}) {
  const t = useTranslations("topicTools");
  return (
    <Card className="p-4">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <Wrench className="size-4" /> {t("heading")}
      </h2>

      <div className="mt-3 flex flex-wrap gap-2">
        <MergeDialog topicId={topicId} />
        <SplitDialog topicId={topicId} posts={posts} />
        <DuplicateControl topicId={topicId} duplicateOf={duplicateOf} />
      </div>
    </Card>
  );
}

function MergeDialog({ topicId }: { topicId: string }) {
  const t = useTranslations("topicTools");
  const serverError = useServerError();
  const common = useTranslations("common");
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
        setError(serverError(result.error));
        return;
      }

      toast.success(t("mergedCount", { count: result.moved }));
      setOpen(false);
      router.push(`/t/${result.targetSlug}`);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Merge /> {t("mergeAction")}
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("mergeTitle")}</DialogTitle>
          <DialogDescription>{t("mergeBody")}</DialogDescription>
        </DialogHeader>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="space-y-4">
          <Field label={t("mergeTarget")} htmlFor="merge-target" hint={t("mergeTargetHint")}>
            <Input
              id="merge-target"
              value={targetSlug}
              placeholder="kak-uskorit-zapros"
              onChange={(event) => setTargetSlug(event.target.value)}
            />
          </Field>

          <Field label={common("reason")} htmlFor="merge-reason" hint={t("reasonHint")}>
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
            {common("cancel")}
          </Button>
          <Button onClick={submit} disabled={pending || !targetSlug.trim()}>
            {pending ? t("merging") : t("merge")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Marking a topic as a repeat of another, or taking the mark off again.
 *
 * It sits beside merge because a moderator reaches this block with the same question in mind,
 * and the choice between them is the interesting part: merge when the second conversation adds
 * nothing, mark a duplicate when it does but belongs behind the first.
 */
function DuplicateControl({
  topicId,
  duplicateOf
}: {
  topicId: string;
  duplicateOf: { slug: string; title: string } | null;
}) {
  const t = useTranslations("topicTools");
  const serverError = useServerError();
  const common = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [originalSlug, setOriginalSlug] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (duplicateOf) {
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await clearDuplicateAction({ topicId });
            if (!result.ok) {
              toast.error(serverError(result.error));
              return;
            }
            toast.success(t("duplicateCleared"));
            router.refresh();
          })
        }
      >
        <Copy /> {t("clearDuplicate")}
      </Button>
    );
  }

  function submit() {
    setError(null);

    startTransition(async () => {
      const result = await markDuplicateAction({
        topicId,
        // A moderator pastes the whole address as often as the slug alone.
        originalSlug: originalSlug.trim().replace(/^.*\/t\//, ""),
        reason: reason.trim() || undefined
      });

      if (!result.ok) {
        setError(serverError(result.error));
        return;
      }

      toast.success(t("markedDuplicate"));
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Copy /> {t("duplicateAction")}
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("duplicateTitle")}</DialogTitle>
          <DialogDescription>{t("duplicateBody")}</DialogDescription>
        </DialogHeader>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="space-y-4">
          <Field
            label={t("duplicateOriginal")}
            htmlFor="duplicate-original"
            hint={t("mergeTargetHint")}
          >
            <Input
              id="duplicate-original"
              value={originalSlug}
              placeholder="kak-uskorit-zapros"
              onChange={(event) => setOriginalSlug(event.target.value)}
            />
          </Field>

          <Field label={common("reason")} htmlFor="duplicate-reason" hint={t("reasonHint")}>
            <Input
              id="duplicate-reason"
              maxLength={200}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button onClick={submit} disabled={pending || !originalSlug.trim()}>
            {pending ? t("marking") : t("markDuplicate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SplitDialog({ topicId, posts }: { topicId: string; posts: SplitCandidate[] }) {
  const t = useTranslations("topicTools");
  const serverError = useServerError();
  const common = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // The first post carries the topic itself and cannot be split out.
  const candidates = posts.filter((item) => item.position > 1);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
    );
  }

  /** The common case: the conversation went sideways from some point onward. */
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
        setError(serverError(result.error));
        return;
      }

      toast.success(t("splitCount", { count: result.moved }));
      setOpen(false);
      router.push(`/t/${result.slug}`);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={candidates.length === 0}>
          <Scissors /> {t("splitAction")}
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("splitTitle")}</DialogTitle>
          <DialogDescription>{t("splitBody")}</DialogDescription>
        </DialogHeader>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="space-y-4">
          <Field label={t("splitNewTitle")} htmlFor="split-title">
            <Input
              id="split-title"
              maxLength={180}
              value={title}
              placeholder={t("splitTitlePlaceholder")}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">
              {t("posts")} {selected.length > 0 ? t("selected", { count: selected.length }) : ""}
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
                    {t("andOnward")}
                  </button>
                </div>
              ))}
            </div>
          </fieldset>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button
            onClick={submit}
            disabled={pending || selected.length === 0 || title.trim().length < 3}
          >
            {pending ? t("splitting") : t("split")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
