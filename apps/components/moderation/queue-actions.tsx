"use client";

import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import {
  approvePostAction,
  decideMembershipAction,
  resolveReportAction
} from "@/app/actions/moderation";
import { Button } from "@/components/ui/button";
import { useServerError } from "@/components/server-error";

export function ApprovePostButton({ postId }: { postId: string }) {
  const t = useTranslations("moderation");
  const serverError = useServerError();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await approvePostAction(postId);
          toast[result.ok ? "success" : "error"](
            result.ok ? t("postApproved") : serverError(result.error)
          );
        })
      }
    >
      <Check /> {t("approve")}
    </Button>
  );
}

export function DecideMembershipButtons({ userId }: { userId: string }) {
  const t = useTranslations("moderation");
  const serverError = useServerError();
  const [pending, startTransition] = useTransition();

  function decide(approve: boolean) {
    startTransition(async () => {
      const result = await decideMembershipAction({ userId, approve });
      toast[result.ok ? "success" : "error"](
        result.ok ? (approve ? t("memberLetIn") : t("memberTurnedAway")) : serverError(result.error)
      );
    });
  }

  return (
    <div className="flex gap-1">
      <Button size="sm" disabled={pending} onClick={() => decide(true)}>
        <Check /> {t("letIn")}
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => decide(false)}>
        <X /> {t("turnAway")}
      </Button>
    </div>
  );
}

export function ResolveReportButtons({ reportId }: { reportId: string }) {
  const t = useTranslations("moderation");
  const serverError = useServerError();
  const [pending, startTransition] = useTransition();

  function resolve(state: "resolved" | "rejected") {
    startTransition(async () => {
      const result = await resolveReportAction({ reportId, state });
      toast[result.ok ? "success" : "error"](
        result.ok
          ? state === "resolved"
            ? t("reportClosed")
            : t("reportRejected")
          : serverError(result.error)
      );
    });
  }

  return (
    <div className="flex gap-1">
      <Button size="sm" disabled={pending} onClick={() => resolve("resolved")}>
        <Check /> {t("accept")}
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => resolve("rejected")}>
        <X /> {t("reject")}
      </Button>
    </div>
  );
}
