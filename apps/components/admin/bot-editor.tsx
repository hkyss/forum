"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { retireBotAction, updateBotAction } from "@/app/actions/admin-bots";
import { BotForm, type BotFormDraft } from "@/components/admin/bot-form";
import { useServerError } from "@/components/server-error";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";

export function BotEditor({
  id,
  initial,
  isPreinstalled,
  categories,
  tags
}: {
  id: string;
  initial: BotFormDraft;
  isPreinstalled: boolean;
  categories: { id: string; name: string }[];
  tags: { id: string; name: string }[];
}) {
  const t = useTranslations("bots");
  const serverError = useServerError();
  const router = useRouter();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setError(null);

    startTransition(async () => {
      const result = await updateBotAction(id, toInput(draft));

      if (!result.ok) {
        setError(serverError(result.error));
        return;
      }

      toast.success(t("saved"));
      router.refresh();
    });
  }

  function retire() {
    startTransition(async () => {
      const result = await retireBotAction(id);

      if (!result.ok) {
        setError(serverError(result.error));
        return;
      }

      toast.success(t("retired"));
      router.push("/admin/bots");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <BotForm draft={draft} onChange={setDraft} categories={categories} tags={tags} />

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={save} disabled={pending}>
          {t("save")}
        </Button>
        <Button variant="ghost" onClick={retire} disabled={pending}>
          {t("retire")}
        </Button>
        <p className="text-xs text-muted-foreground">
          {isPreinstalled ? t("preinstalledHint") : t("retireHint")}
        </p>
      </div>
    </div>
  );
}

/** The form speaks in strings; the action wants the shape the domain validates. */
export function toInput(draft: BotFormDraft) {
  return {
    name: draft.name,
    explanation: draft.explanation.trim() || null,
    trigger: draft.trigger,
    mode: draft.mode,
    conditions: draft.conditions.map((condition) => ({
      kind: condition.kind,
      numberValue: condition.numberValue,
      flagValue: condition.flagValue,
      textValues: condition.textValues,
      categoryIds: condition.categoryIds,
      tagIds: condition.tagIds
    })),
    actions: draft.actions.map((action) => ({
      kind: action.kind,
      reason: action.reason,
      targetCategoryId: action.targetCategoryId,
      note: action.note
    }))
  };
}
