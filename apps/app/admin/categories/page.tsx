import { FolderTree } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CategoryCreate } from "@/components/admin/category-create";
import { CategoryTree } from "@/components/admin/category-tree";
import { Card, EmptyState } from "@/components/ui/card";
import { adminListCategories } from "@/lib/admin/categories";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin");
  return { title: t("categories"), robots: { index: false } };
}

export default async function AdminCategoriesPage() {
  const t = await getTranslations("admin");
  const categories = await adminListCategories();

  const parents = categories.map((item) => ({ id: item.id, name: item.name }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <FolderTree className="size-5" /> {t("categories")}
        </h1>
        <CategoryCreate parents={parents} />
      </div>

      {categories.length === 0 ? (
        <Card>
          <EmptyState title={t("noCategories")} description={t("noCategoriesHint")} />
        </Card>
      ) : (
        <CategoryTree categories={categories} />
      )}

      <p className="text-xs text-muted-foreground">{t("archiveHint")}</p>
    </div>
  );
}
