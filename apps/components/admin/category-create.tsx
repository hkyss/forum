"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createCategoryAction } from "@/app/actions/admin-categories";
import { CategoryForm, EMPTY_DRAFT, type CategoryDraft } from "@/components/admin/category-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { useServerError } from "@/components/server-error";

export function CategoryCreate({ parents }: { parents: { id: string; name: string }[] }) {
  const t = useTranslations("admin");
  const serverError = useServerError();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<CategoryDraft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null);

    startTransition(async () => {
      const result = await createCategoryAction({
        ...draft,
        slug: draft.slug || undefined,
        description: draft.description || undefined,
        color: draft.color || undefined
      });

      if (!result.ok) {
        setError(serverError(result.error));
        return;
      }

      setOpen(false);
      setDraft(EMPTY_DRAFT);
      toast.success(t("categoryCreated"));
      router.push(`/admin/categories/${result.id}`);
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
          <Plus /> {t("newCategory")}
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("newCategory")}</DialogTitle>
        </DialogHeader>

        <CategoryForm
          draft={draft}
          onChange={setDraft}
          parents={parents}
          submitLabel={t("create")}
          pending={pending}
          error={error}
          onSubmit={submit}
          onCancel={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
