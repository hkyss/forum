"use client";

import {
  Copy,
  FolderInput,
  Lock,
  LockOpen,
  Merge,
  Pin,
  PinOff,
  Scissors,
  Wrench
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { moveTopicAction, setTopicFlagsAction } from "@/app/actions/moderation";
import {
  clearDuplicateAction,
  markDuplicateAction,
  mergeTopicsAction,
  splitTopicAction
} from "@/app/actions/topic-moderation";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { Checkbox, Field, Input, RequiredMark, Select } from "@/components/ui/input";
import { truncate } from "@/lib/utils";
import { useServerError } from "@/components/server-error";

export type SplitCandidate = { id: string; position: number; excerpt: string };
export type MoveTarget = { slug: string; name: string };

type OpenDialog = "merge" | "split" | "duplicate" | "move" | null;

/**
 * Moderator tools over a whole topic. They sit in the topic's header beside subscribing and
 * reporting — everything that acts on the topic as a whole is in one place, and a moderator
 * reaches them from any page of the conversation without scrolling to its end.
 *
 * Nothing here fires from the menu alone except locking and pinning, which are one click back
 * again; the rest asks for a destination or a selection in a dialog first. The dialogs are held
 * open from here rather than by their own triggers, because the menu closes on the way in.
 */
export function TopicTools({
  topicId,
  isPinned,
  isLocked,
  duplicateOf,
  posts,
  categories
}: {
  topicId: string;
  isPinned: boolean;
  isLocked: boolean;
  duplicateOf: { slug: string; title: string } | null;
  posts: SplitCandidate[];
  /** Categories the moderator may move this topic into — the current one is not among them. */
  categories: MoveTarget[];
}) {
  const t = useTranslations("topicTools");
  const serverError = useServerError();
  const router = useRouter();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [pending, startTransition] = useTransition();

  // The first post carries the topic itself and cannot be split out.
  const splitCandidates = posts.filter((item) => item.position > 1);

  function setFlags(input: { isPinned?: boolean; isLocked?: boolean }, message: string) {
    startTransition(async () => {
      const result = await setTopicFlagsAction({ topicId, ...input });
      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }
      toast.success(message);
      router.refresh();
    });
  }

  function clearDuplicate() {
    startTransition(async () => {
      const result = await clearDuplicateAction({ topicId });
      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }
      toast.success(t("duplicateCleared"));
      router.refresh();
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" title={t("heading")} aria-label={t("heading")}>
            <Wrench />
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end">
          <DropdownMenuLabel>{t("heading")}</DropdownMenuLabel>

          <DropdownMenuItem
            disabled={pending}
            onSelect={() =>
              setFlags({ isLocked: !isLocked }, isLocked ? t("unlocked") : t("locked"))
            }
          >
            {isLocked ? <LockOpen /> : <Lock />}
            {isLocked ? t("unlock") : t("lock")}
          </DropdownMenuItem>

          <DropdownMenuItem
            disabled={pending}
            onSelect={() =>
              setFlags({ isPinned: !isPinned }, isPinned ? t("unpinned") : t("pinned"))
            }
          >
            {isPinned ? <PinOff /> : <Pin />}
            {isPinned ? t("unpin") : t("pin")}
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem disabled={categories.length === 0} onSelect={() => setDialog("move")}>
            <FolderInput /> {t("moveAction")}
          </DropdownMenuItem>

          <DropdownMenuItem onSelect={() => setDialog("merge")}>
            <Merge /> {t("mergeAction")}
          </DropdownMenuItem>

          <DropdownMenuItem
            disabled={splitCandidates.length === 0}
            onSelect={() => setDialog("split")}
          >
            <Scissors /> {t("splitAction")}
          </DropdownMenuItem>

          {duplicateOf ? (
            <DropdownMenuItem disabled={pending} onSelect={clearDuplicate}>
              <Copy /> {t("clearDuplicate")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => setDialog("duplicate")}>
              <Copy /> {t("duplicateAction")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <MoveDialog
        topicId={topicId}
        categories={categories}
        open={dialog === "move"}
        onOpenChange={(value) => setDialog(value ? "move" : null)}
      />

      <MergeDialog
        topicId={topicId}
        open={dialog === "merge"}
        onOpenChange={(value) => setDialog(value ? "merge" : null)}
      />

      <SplitDialog
        topicId={topicId}
        candidates={splitCandidates}
        open={dialog === "split"}
        onOpenChange={(value) => setDialog(value ? "split" : null)}
      />

      <DuplicateDialog
        topicId={topicId}
        open={dialog === "duplicate"}
        onOpenChange={(value) => setDialog(value ? "duplicate" : null)}
      />
    </>
  );
}

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void };

function MoveDialog({
  topicId,
  categories,
  open,
  onOpenChange
}: DialogProps & { topicId: string; categories: MoveTarget[] }) {
  const t = useTranslations("topicTools");
  const serverError = useServerError();
  const common = useTranslations("common");
  const router = useRouter();
  const [categorySlug, setCategorySlug] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null);

    startTransition(async () => {
      const result = await moveTopicAction({
        topicId,
        categorySlug,
        reason: reason.trim() || undefined
      });

      if (!result.ok) {
        setError(serverError(result.error));
        return;
      }

      toast.success(t("moved"));
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("moveTitle")}</DialogTitle>
          <DialogDescription>{t("moveBody")}</DialogDescription>
        </DialogHeader>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="space-y-4">
          <Field label={t("moveTarget")} htmlFor="move-category" required>
            <Select
              id="move-category"
              value={categorySlug}
              onChange={(event) => setCategorySlug(event.target.value)}
            >
              <option value="">{t("moveTargetEmpty")}</option>
              {categories.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={common("reason")} htmlFor="move-reason" hint={t("reasonHint")}>
            <Input
              id="move-reason"
              maxLength={200}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button onClick={submit} disabled={pending || !categorySlug}>
            {pending ? t("moving") : t("move")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MergeDialog({ topicId, open, onOpenChange }: DialogProps & { topicId: string }) {
  const t = useTranslations("topicTools");
  const serverError = useServerError();
  const common = useTranslations("common");
  const router = useRouter();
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
      onOpenChange(false);
      router.push(`/t/${result.targetSlug}`);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("mergeTitle")}</DialogTitle>
          <DialogDescription>{t("mergeBody")}</DialogDescription>
        </DialogHeader>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="space-y-4">
          <Field
            label={t("mergeTarget")}
            htmlFor="merge-target"
            hint={t("mergeTargetHint")}
            required
          >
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
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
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
 * Marking a topic as a repeat of another.
 *
 * It sits beside merge because a moderator reaches for them with the same question in mind,
 * and the choice between them is the interesting part: merge when the second conversation adds
 * nothing, mark a duplicate when it does but belongs behind the first.
 */
function DuplicateDialog({ topicId, open, onOpenChange }: DialogProps & { topicId: string }) {
  const t = useTranslations("topicTools");
  const serverError = useServerError();
  const common = useTranslations("common");
  const router = useRouter();
  const [originalSlug, setOriginalSlug] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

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
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
            required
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
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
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

function SplitDialog({
  topicId,
  candidates,
  open,
  onOpenChange
}: DialogProps & { topicId: string; candidates: SplitCandidate[] }) {
  const t = useTranslations("topicTools");
  const serverError = useServerError();
  const common = useTranslations("common");
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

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
      onOpenChange(false);
      router.push(`/t/${result.slug}`);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("splitTitle")}</DialogTitle>
          <DialogDescription>{t("splitBody")}</DialogDescription>
        </DialogHeader>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="space-y-4">
          <Field label={t("splitNewTitle")} htmlFor="split-title" required>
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
              {t("posts")}
              <RequiredMark />{" "}
              {selected.length > 0 ? t("selected", { count: selected.length }) : ""}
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
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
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
