"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateCategoryAction } from "@/app/actions/admin-categories";
import { CategoryForm, type CategoryDraft } from "@/components/admin/category-form";
import type { AdminCategory } from "@/lib/admin/categories";
import { useServerError } from "@/components/server-error";

export function CategoryEdit({
  category,
  parents
}: {
  category: AdminCategory;
  parents: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("admin");
  const serverError = useServerError();
  const common = useTranslations("common");
  const [pending, startTransition] = useTransition();

  const [draft, setDraft] = useState<CategoryDraft>({
    name: category.name,
    slug: category.slug,
    description: category.description ?? "",
    color: category.color ?? "#2563eb",
    parentId: category.parentId,
    mode: category.mode,
    view: category.view,
    minRoleRead: category.minRoleRead,
    minRoleCreateTopic: category.minRoleCreateTopic,
    minRoleReply: category.minRoleReply,
    isArchived: category.isArchived
  });

  function submit() {
    setError(null);

    startTransition(async () => {
      const result = await updateCategoryAction(category.id, {
        ...draft,
        slug: draft.slug || undefined,
        description: draft.description || undefined,
        color: draft.color || undefined
      });

      if (!result.ok) {
        setError(serverError(result.error));
        return;
      }

      toast.success(t("saved"));
      router.refresh();
    });
  }

  return (
    <CategoryForm
      draft={draft}
      onChange={setDraft}
      parents={parents}
      selfId={category.id}
      submitLabel={common("save")}
      pending={pending}
      error={error}
      onSubmit={submit}
    />
  );
}
