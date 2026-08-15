"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { fileReportAction } from "@/app/actions/moderation";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, RequiredMark, Textarea } from "@/components/ui/input";
import { REPORT_REASONS, type ReportReason, type ReportTargetType } from "@/lib/moderation/labels";
import { cn } from "@/lib/utils";
import { useServerError } from "@/components/server-error";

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
  const t = useTranslations("report");
  const serverError = useServerError();
  const common = useTranslations("common");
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
          <p className="font-medium">{t("sent")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("sentBody")}</p>
        </div>
        <Button asChild variant="outline">
          <Link href={backHref}>{common("back")}</Link>
        </Button>
      </div>
    );
  }

  function submit() {
    if (!reason) {
      setError(t("pickReason"));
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
        setError(serverError(result.error));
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
        <legend className="text-sm font-medium">
          {t("whatIsWrong")}
          <RequiredMark />
        </legend>

        {/* Two to a row where there is width for it: five boxes the width of the form read as a
            list to work through, and this is a choice of one. */}
        <div className="grid gap-1.5 pt-1 sm:grid-cols-2">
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
              {t(`reasons.${value}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <Field
        label={t("details")}
        htmlFor="details"
        hint={reason === "other" ? t("detailsRequired") : t("detailsOptional")}
        // "Other" is a reason only in name: without the details nobody knows what was reported.
        required={reason === "other"}
      >
        <Textarea
          id="details"
          rows={4}
          maxLength={1000}
          value={details}
          onChange={(event) => setDetails(event.target.value)}
          placeholder={t("detailsPlaceholder")}
        />
      </Field>

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.back()} disabled={pending}>
          {common("cancel")}
        </Button>
        <Button
          onClick={submit}
          disabled={pending || !reason || (reason === "other" && details.trim().length < 5)}
        >
          {pending ? t("sending") : t("submit")}
        </Button>
      </div>
    </div>
  );
}
