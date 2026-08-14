"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { fileReportAction } from "@/app/actions/moderation";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/input";
import {
  REASON_LABEL,
  REPORT_REASONS,
  type ReportReason,
  type ReportTargetType
} from "@/lib/moderation/labels";
import { cn } from "@/lib/utils";

export function ReportForm({
  targetType,
  targetId,
  backHref
}: {
  targetType: ReportTargetType;
  targetId: string;
  backHref: string;
}) {
  const router = useRouter();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  if (sent) {
    return (
      <div className="space-y-4 text-center">
        <CheckCircle2 className="mx-auto size-10 text-success" />
        <div>
          <p className="font-medium">Жалоба отправлена</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Модераторы разберутся и вы получите уведомление о решении.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href={backHref}>Вернуться</Link>
        </Button>
      </div>
    );
  }

  function submit() {
    if (!reason) {
      setError("Выберите причину");
      return;
    }

    setError(null);

    startTransition(async () => {
      const result = await fileReportAction({
        targetType,
        targetId,
        reason,
        details: details.trim() || undefined
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      setSent(true);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Что не так?</legend>

        <div className="space-y-1.5 pt-1">
          {REPORT_REASONS.map((value) => (
            <label
              key={value}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm",
                reason === value ? "border-primary bg-accent" : "border-border hover:bg-muted"
              )}
            >
              <input
                type="radio"
                name="reason"
                value={value}
                checked={reason === value}
                onChange={() => {
                  setReason(value);
                  setError(null);
                }}
                className="accent-[var(--primary)]"
              />
              {REASON_LABEL[value]}
            </label>
          ))}
        </div>
      </fieldset>

      <Field
        label="Подробности"
        htmlFor="details"
        hint={
          reason === "other"
            ? "Опишите, в чём дело — по причине «другое» без пояснения разобраться нельзя"
            : "Необязательно, но помогает разобраться быстрее"
        }
      >
        <Textarea
          id="details"
          rows={4}
          maxLength={1000}
          value={details}
          onChange={(event) => setDetails(event.target.value)}
          placeholder="Что именно нарушено"
        />
      </Field>

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.back()} disabled={pending}>
          Отмена
        </Button>
        <Button
          onClick={submit}
          disabled={pending || !reason || (reason === "other" && details.trim().length < 5)}
        >
          {pending ? "Отправляем…" : "Отправить жалобу"}
        </Button>
      </div>
    </div>
  );
}
