"use client";

import { Copy, Send, Ticket, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { resendInviteAction, revokeInviteAction } from "@/app/actions/invites";
import { TimeAgo } from "@/components/forum/time-ago";
import { useServerError } from "@/components/server-error";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState } from "@/components/ui/card";
import type { InviteState, InviteView } from "@/lib/invites";

const TONE: Record<InviteState, "success" | "neutral" | "warning" | "danger"> = {
  active: "success",
  used: "neutral",
  expired: "warning",
  revoked: "danger"
};

export function InviteList({
  invites,
  showAuthor = false
}: {
  invites: InviteView[];
  /** The admin list mixes everyone's codes, so it names who issued each. */
  showAuthor?: boolean;
}) {
  const t = useTranslations("invites");

  if (invites.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<Ticket className="size-8" />}
          title={t(showAuthor ? "list.emptyAll" : "list.empty")}
          description={t("list.emptyHint")}
        />
      </Card>
    );
  }

  return (
    <ul className="space-y-2">
      {invites.map((invite) => (
        <InviteRow key={invite.id} invite={invite} showAuthor={showAuthor} />
      ))}
    </ul>
  );
}

function InviteRow({ invite, showAuthor }: { invite: InviteView; showAuthor: boolean }) {
  const t = useTranslations("invites");
  const serverError = useServerError();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  async function copy() {
    try {
      await navigator.clipboard.writeText(invite.url);
      toast.success(t("actions.copied"));
    } catch {
      // Clipboard access is refused outside a secure context; the code itself
      // is short enough to retype, so it goes into the message.
      toast.error(t("actions.copyFailed", { code: invite.code }));
    }
  }

  function resend() {
    startTransition(async () => {
      const result = await resendInviteAction(invite.id);
      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }
      toast.success(t("letterSent", { email: result.email }));
    });
  }

  function revoke() {
    startTransition(async () => {
      const result = await revokeInviteAction(invite.id);
      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }
      toast.success(t("actions.revoked"));
      router.refresh();
    });
  }

  return (
    <li>
      <Card className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
        <code className="font-mono text-sm tracking-wider">{invite.code}</code>
        <Badge tone={TONE[invite.state]}>{t(`state.${invite.state}`)}</Badge>

        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {invite.email ? <span className="truncate">{invite.email}</span> : null}

          {invite.usesLeft > 1 ? <span>{t("usesLeft", { count: invite.usesLeft })}</span> : null}

          {invite.state === "active" && invite.expiresAt ? (
            <span>
              {t("expires")} <TimeAgo date={invite.expiresAt} />
            </span>
          ) : null}

          {showAuthor && invite.createdBy ? (
            <span>
              {t("invitedBy")}{" "}
              <Link href={`/u/${invite.createdBy.username}`} className="hover:underline">
                @{invite.createdBy.username}
              </Link>
            </span>
          ) : null}

          {invite.redeemedBy.length > 0 ? (
            <span className="flex flex-wrap items-center gap-1">
              {t("arrived")}
              {invite.redeemedBy.map((person) => (
                <Link
                  key={person.id}
                  href={`/u/${person.username}`}
                  className="text-foreground hover:underline"
                >
                  @{person.username}
                </Link>
              ))}
            </span>
          ) : null}
        </div>

        <div className="ml-auto flex items-center gap-1">
          {invite.state === "active" ? (
            <>
              <Button variant="ghost" size="icon" aria-label={t("actions.copy")} onClick={copy}>
                <Copy />
              </Button>

              {invite.email ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("actions.resend")}
                  disabled={pending}
                  onClick={resend}
                >
                  <Send />
                </Button>
              ) : null}

              <Button
                variant="ghost"
                size="icon"
                aria-label={t("actions.revoke")}
                disabled={pending}
                onClick={revoke}
              >
                <X />
              </Button>
            </>
          ) : null}
        </div>
      </Card>
    </li>
  );
}
