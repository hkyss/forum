"use client";

import { BarChart3, Check, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { closePollAction, voteAction } from "@/app/actions/polls";
import { TimeAgo } from "@/components/forum/time-ago";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PollView } from "@/lib/forum/polls";
import { Count } from "@/components/forum/count";
import { cn } from "@/lib/utils";
import { useServerError } from "@/components/server-error";

export function PollCard({ poll, topicSlug }: { poll: PollView; topicSlug: string }) {
  const t = useTranslations("poll");
  const serverError = useServerError();
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(poll.myChoices);
  const [pending, startTransition] = useTransition();

  const multiple = poll.maxChoices > 1;
  const changed =
    selected.length !== poll.myChoices.length ||
    selected.some((id) => !poll.myChoices.includes(id));

  function toggle(optionId: string) {
    if (!poll.canVote) return;

    setSelected((current) => {
      if (!multiple) return current.includes(optionId) ? [] : [optionId];

      if (current.includes(optionId)) return current.filter((id) => id !== optionId);
      if (current.length >= poll.maxChoices) {
        toast.error(t("maxChoices", { count: poll.maxChoices }));
        return current;
      }
      return [...current, optionId];
    });
  }

  function submit() {
    startTransition(async () => {
      const result = await voteAction({ pollId: poll.id, optionIds: selected, topicSlug });

      if (!result.ok) {
        toast.error(serverError(result.error));
        setSelected(poll.myChoices);
        return;
      }

      toast.success(result.voted ? t("voteCounted") : t("voteWithdrawn"));
      router.refresh();
    });
  }

  function close() {
    startTransition(async () => {
      const result = await closePollAction({ pollId: poll.id, topicSlug });
      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }
      toast.success(t("closedToast"));
      router.refresh();
    });
  }

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="flex items-center gap-2 font-medium">
          <BarChart3 className="size-4 text-muted-foreground" />
          {poll.question}
        </h2>

        {poll.isClosed ? (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Lock className="size-3" /> {t("closed")}
          </span>
        ) : poll.closesAt ? (
          <span className="text-xs text-muted-foreground">
            {t("until")} <TimeAgo date={poll.closesAt} />
          </span>
        ) : null}
      </div>

      <p className="mt-1 text-xs text-muted-foreground">
        {multiple ? t("upTo", { count: poll.maxChoices }) : t("oneChoice")}
        {poll.isAnonymous ? ` · ${t("anonymous")}` : ` · ${t("namedVotes")}`}
      </p>

      <ul className="mt-3 space-y-1.5">
        {poll.options.map((option) => {
          const mine = selected.includes(option.id);
          const percent = Math.round(option.share * 100);

          return (
            <li key={option.id}>
              <button
                type="button"
                disabled={!poll.canVote || pending}
                onClick={() => toggle(option.id)}
                aria-pressed={mine}
                className={cn(
                  "relative w-full overflow-hidden rounded-md border px-3 py-2 text-left text-sm",
                  poll.canVote ? "cursor-pointer hover:bg-muted" : "cursor-default",
                  mine ? "border-primary" : "border-border"
                )}
              >
                {/* The result bar is the button's own background rather than a separate
                    element, so it never gets in the way of hitting the option. */}
                <span
                  className="absolute inset-y-0 left-0 bg-accent/60"
                  style={{ width: `${percent}%` }}
                  aria-hidden
                />

                <span className="relative flex items-center gap-2">
                  <span
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center border",
                      multiple ? "rounded-sm" : "rounded-full",
                      mine ? "border-primary bg-primary text-primary-foreground" : "border-input"
                    )}
                  >
                    {mine ? <Check className="size-3" /> : null}
                  </span>

                  <span className="flex-1">{option.text}</span>

                  <span className="shrink-0 text-xs text-muted-foreground">
                    {percent}% · {option.votesCount}
                  </span>
                </span>
              </button>

              {!poll.isAnonymous && option.voters.length > 0 ? (
                <p className="mt-0.5 pl-3 text-xs text-muted-foreground">
                  {option.voters.slice(0, 8).map((voter, index) => (
                    <span key={voter.username}>
                      {index > 0 ? ", " : ""}
                      <Link href={`/u/${voter.username}`} className="hover:text-foreground">
                        {voter.name}
                      </Link>
                    </span>
                  ))}
                  {option.voters.length > 8
                    ? ` ${t("andMore", { count: option.voters.length - 8 })}`
                    : ""}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <p className="text-xs text-muted-foreground">
          <Count kind="votes" count={poll.votesCount} />
        </p>

        <div className="ml-auto flex gap-2">
          {poll.canClose ? (
            <Button variant="ghost" size="sm" onClick={close} disabled={pending}>
              {t("closePoll")}
            </Button>
          ) : null}

          {poll.canVote ? (
            <Button size="sm" onClick={submit} disabled={pending || !changed}>
              {pending
                ? t("counting")
                : poll.myChoices.length > 0 && selected.length === 0
                  ? t("withdrawVote")
                  : poll.myChoices.length > 0
                    ? t("changeVote")
                    : t("vote")}
            </Button>
          ) : null}
        </div>
      </div>

      {!poll.canVote && !poll.isClosed ? (
        <p className="mt-2 text-xs text-muted-foreground">{t("whoCanVote")}</p>
      ) : null}
    </Card>
  );
}
