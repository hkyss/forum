"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createBotAction } from "@/app/actions/admin-bots";
import { toInput } from "@/components/admin/bot-editor";
import { BotForm, EMPTY_BOT, type BotFormDraft } from "@/components/admin/bot-form";
import { useServerError } from "@/components/server-error";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";

export function BotCreate({
  categories,
  tags
}: {
  categories: { id: string; name: string }[];
  tags: { id: string; name: string }[];
}) {
  const t = useTranslations("bots");
  const serverError = useServerError();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<BotFormDraft>(EMPTY_BOT);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null);

    startTransition(async () => {
      const result = await createBotAction(toInput(draft));

      if (!result.ok) {
        setError(serverError(result.error));
        return;
      }

      setOpen(false);
      setDraft(EMPTY_BOT);
      toast.success(t("created"));
      router.push(`/admin/bots/${result.id}`);
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="size-4" /> {t("newBot")}
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("newBot")}</DialogTitle>
        </DialogHeader>

        <BotForm draft={draft} onChange={setDraft} categories={categories} tags={tags} />

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button onClick={submit} disabled={pending}>
            {t("create")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
