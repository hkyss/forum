import { MessagesSquare } from "lucide-react";
import Link from "next/link";
import { CategoryCard } from "@/components/forum/category-card";
import { TopicRow } from "@/components/forum/topic-row";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { listCategories, listTopics } from "@/lib/forum/queries";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export default async function HomePage() {
  const viewer = await getViewer();
  const settings = await getSettings();

  // Закрытый форум не показывает гостю даже названия категорий.
  if (settings.membersOnly && !viewer.user) {
    return (
      <EmptyState
        icon={<MessagesSquare className="size-10" />}
        title={settings.forumName}
        description="Форум доступен только участникам. Войдите, чтобы читать обсуждения."
        action={
          <Button asChild>
            <Link href="/sign-in">Войти</Link>
          </Button>
        }
      />
    );
  }

  const [categories, latest] = await Promise.all([
    listCategories(viewer),
    listTopics(viewer, { perPage: 10 })
  ]);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold">Категории</h1>
          {viewer.user ? (
            <Button asChild size="sm">
              <Link href="/new">Новая тема</Link>
            </Button>
          ) : null}
        </div>

        {categories.length === 0 ? (
          <Card>
            <EmptyState
              title="Категорий пока нет"
              description={
                viewer.role === "admin"
                  ? "Создайте первую категорию в админке — форум оживёт сразу."
                  : "Администратор ещё не завёл ни одного раздела."
              }
              action={
                viewer.role === "admin" ? (
                  <Button asChild size="sm">
                    <Link href="/admin/categories">В админку</Link>
                  </Button>
                ) : null
              }
            />
          </Card>
        ) : (
          <div className="space-y-3">
            {categories.map((category) => (
              <CategoryCard key={category.id} category={category} />
            ))}
          </div>
        )}
      </section>

      <aside className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Свежее</h2>
          <Link href="/latest" className="text-sm text-muted-foreground hover:text-foreground">
            всё
          </Link>
        </div>

        <Card className="divide-y divide-border">
          {latest.items.length === 0 ? (
            <EmptyState title="Обсуждений пока нет" className="py-10" />
          ) : (
            latest.items.map((topic) => <TopicRow key={topic.id} topic={topic} showCategory />)
          )}
        </Card>
      </aside>
    </div>
  );
}
