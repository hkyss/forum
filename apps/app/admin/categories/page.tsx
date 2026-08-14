import { FolderTree } from "lucide-react";
import type { Metadata } from "next";
import { CategoryCreate } from "@/components/admin/category-create";
import { CategoryTree } from "@/components/admin/category-tree";
import { Card, EmptyState } from "@/components/ui/card";
import { adminListCategories } from "@/lib/admin/categories";

export const metadata: Metadata = { title: "Категории" };

export default async function AdminCategoriesPage() {
  const categories = await adminListCategories();

  const parents = categories.map((item) => ({ id: item.id, name: item.name }));

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <FolderTree className="size-5" /> Категории
        </h1>
        <CategoryCreate parents={parents} />
      </div>

      {categories.length === 0 ? (
        <Card>
          <EmptyState
            title="Категорий пока нет"
            description="Заведите первую — форум сразу оживёт. Вложенность поддерживается до двух уровней."
          />
        </Card>
      ) : (
        <CategoryTree categories={categories} />
      )}

      <p className="text-xs text-muted-foreground">
        Категорию с темами нельзя удалить — её можно отправить в архив: она останется читаемой, но
        новые темы в ней не заведут.
      </p>
    </div>
  );
}
