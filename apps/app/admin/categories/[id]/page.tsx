import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CategoryEdit } from "@/components/admin/category-edit";
import { CategoryModerators } from "@/components/admin/category-moderators";
import { Card } from "@/components/ui/card";
import { adminListCategories, getAdminCategory } from "@/lib/admin/categories";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const item = await getAdminCategory(id);
  return { title: item ? item.name : "Категория" };
}

export default async function AdminCategoryPage({ params }: Props) {
  const { id } = await params;

  const [item, tree] = await Promise.all([getAdminCategory(id), adminListCategories()]);
  if (!item) notFound();

  // Родителем может быть только категория верхнего уровня, и не сама эта.
  const parents = tree
    .filter((candidate) => candidate.id !== id)
    .map((candidate) => ({ id: candidate.id, name: candidate.name }));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link
        href="/admin/categories"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Все категории
      </Link>

      <div>
        <h1 className="text-xl font-semibold">{item.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          <Link href={`/c/${item.slug}`} className="hover:text-foreground">
            /c/{item.slug}
          </Link>{" "}
          · {item.topicsCount} тем · {item.postsCount} сообщений
        </p>
      </div>

      <Card className="p-5">
        <CategoryEdit category={item} parents={parents} />
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-medium">Модераторы категории</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Получают права модератора только здесь. Глобальные модераторы и админы имеют их везде и в
          этот список не входят.
        </p>

        <CategoryModerators categoryId={item.id} moderators={item.moderators} />
      </Card>
    </div>
  );
}
