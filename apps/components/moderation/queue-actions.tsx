"use client";

import { Check, X } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { approvePostAction, resolveReportAction } from "@/app/actions/moderation";
import { Button } from "@/components/ui/button";

export function ApprovePostButton({ postId }: { postId: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await approvePostAction(postId);
          toast[result.ok ? "success" : "error"](
            result.ok ? "Сообщение опубликовано" : result.error
          );
        })
      }
    >
      <Check /> Пропустить
    </Button>
  );
}

export function ResolveReportButtons({ reportId }: { reportId: string }) {
  const [pending, startTransition] = useTransition();

  function resolve(state: "resolved" | "rejected") {
    startTransition(async () => {
      const result = await resolveReportAction({ reportId, state });
      toast[result.ok ? "success" : "error"](
        result.ok ? (state === "resolved" ? "Жалоба закрыта" : "Жалоба отклонена") : result.error
      );
    });
  }

  return (
    <div className="flex gap-1">
      <Button size="sm" disabled={pending} onClick={() => resolve("resolved")}>
        <Check /> Принять
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => resolve("rejected")}>
        <X /> Отклонить
      </Button>
    </div>
  );
}
