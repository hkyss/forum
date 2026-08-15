"use client";

import { Flag, MessageSquare, UserMinus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { toggleIgnoreAction } from "@/app/actions/messaging";
import { Button } from "@/components/ui/button";
import { useServerError } from "@/components/server-error";

/**
 * Actions on somebody else's profile. An ignore is the member's own decision and holds only
 * for them: the ignored person sees neither the block nor a reason for it.
 */
export function ProfileActions({
  userId,
  username,
  ignored,
  canIgnore
}: {
  userId: string;
  username: string;
  ignored: boolean;
  canIgnore: boolean;
}) {
  const t = useTranslations("messages");
  const serverError = useServerError();
  const report = useTranslations("report");
  const router = useRouter();
  const [isIgnored, setIsIgnored] = useState(ignored);
  const [pending, startTransition] = useTransition();

  function toggle() {
    startTransition(async () => {
      const result = await toggleIgnoreAction(username);

      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }

      setIsIgnored(result.ignored);
      toast.success(result.ignored ? t("ignoreOn") : t("ignoreOff"));
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap gap-2">
      {!isIgnored ? (
        <Button asChild size="sm" variant="outline">
          <Link href={`/messages/new?to=${username}`}>
            <MessageSquare /> {t("write")}
          </Link>
        </Button>
      ) : null}

      {canIgnore ? (
        <Button
          size="sm"
          variant={isIgnored ? "secondary" : "ghost"}
          onClick={toggle}
          disabled={pending}
        >
          {isIgnored ? <UserPlus /> : <UserMinus />}
          {isIgnored ? t("unignore") : t("ignore")}
        </Button>
      ) : null}

      <Button asChild size="icon" variant="ghost" className="size-9" title={report("title")}>
        <Link
          href={`/report?target=user&id=${userId}`}
          aria-label={report("headingFor", { target: report("targets.user") })}
        >
          <Flag />
        </Link>
      </Button>
    </div>
  );
}
