import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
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
  const t = await getTranslations("admin");
  return { title: item ? item.name : t("category"), robots: { index: false } };
}

export default async function AdminCategoryPage({ params }: Props) {
  const t = await getTranslations("admin");
  const { id } = await params;

  const [item, tree] = await Promise.all([getAdminCategory(id), adminListCategories()]);
  if (!item) notFound();

  // Only a top-level category can be a parent, and not this one itself.
  const parents = tree
    .filter((candidate) => candidate.id !== id)
    .map((candidate) => ({ id: candidate.id, name: candidate.name }));

  return (
    <div className="space-y-5">
      <div>
        <Link
          href="/admin/categories"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" /> {t("allCategories")}
        </Link>

        <h1 className="mt-2 text-xl font-semibold">{item.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          <Link href={`/c/${item.slug}`} className="hover:text-foreground">
            /c/{item.slug}
          </Link>{" "}
          · <span className="tnum">{item.topicsCount}</span> {t("topicsWord")} ·{" "}
          <span className="tnum">{item.postsCount}</span> {t("postsWord")}
        </p>
      </div>

      {/* The category itself and the people who keep it stand side by side: they are edited in
          the same sitting, and neither is long enough to fill the page alone. */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,32rem)_minmax(0,24rem)]">
        <Card className="p-5">
          <CategoryEdit category={item} parents={parents} />
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-medium">{t("categoryModerators")}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{t("categoryModeratorsHint")}</p>

          <CategoryModerators categoryId={item.id} moderators={item.moderators} />
        </Card>
      </div>
    </div>
  );
}
