import { MessagesSquare } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { CategoryCard } from "@/components/forum/category-card";
import { SectionHeading } from "@/components/forum/section-heading";
import { CategoryListSkeleton, TopicListSkeleton } from "@/components/forum/skeletons";
import { TopicRow } from "@/components/forum/topic-row";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/card";
import { listCategories, listTopics } from "@/lib/forum/queries";
import { canReadForum, getViewer, type Viewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

/**
 * The two lists are fetched behind boundaries of their own rather than together above the
 * page. What the forum is called, what its sections are headed and where a new topic is
 * written do not wait on a query, and the sidebar — the slower and the lesser of the two —
 * no longer holds up the categories beside it.
 */
async function Categories({ viewer }: { viewer: Viewer }) {
  const [categories, t] = await Promise.all([listCategories(viewer), getTranslations("home")]);

  if (categories.length === 0) {
    return (
      <EmptyState
        title={t("noCategories")}
        description={viewer.role === "admin" ? t("noCategoriesAdmin") : t("noCategoriesMember")}
        action={
          viewer.role === "admin" ? (
            <Button asChild size="sm">
              <Link href="/admin/categories">{t("toAdmin")}</Link>
            </Button>
          ) : null
        }
      />
    );
  }

  return (
    <div>
      {categories.map((category) => (
        <CategoryCard key={category.id} category={category} />
      ))}
    </div>
  );
}

async function LatestTopics({ viewer }: { viewer: Viewer }) {
  const [latest, t] = await Promise.all([
    listTopics(viewer, { perPage: 10 }),
    getTranslations("home")
  ]);

  if (latest.items.length === 0) return <EmptyState title={t("noTopics")} className="py-10" />;

  return (
    <div>
      {latest.items.map((topic) => (
        <TopicRow key={topic.id} topic={topic} showCategory compact />
      ))}
    </div>
  );
}

export default async function HomePage() {
  const [viewer, settings, t, nav, common, forum] = await Promise.all([
    getViewer(),
    getSettings(),
    getTranslations("home"),
    getTranslations("nav"),
    getTranslations("common"),
    getTranslations("forum")
  ]);

  // The door of a members-only forum: a guest does not get even the names of its categories,
  // and every other page sends them here rather than drawing a second one.
  if (!canReadForum(viewer, settings)) {
    return (
      <EmptyState
        icon={<MessagesSquare className="size-10" />}
        title={settings.forumName}
        description={t("membersOnlyBody")}
        action={
          // Both ways through a shut door belong on the door. A stranger who is told to come
          // back as a member has no reason to go looking in the header for how one is made —
          // and if this forum does not make new members, the offer is honestly absent.
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button asChild>
              <Link href="/sign-in">{nav("signIn")}</Link>
            </Button>
            {settings.registrationMode !== "closed" ? (
              <Button asChild variant="outline">
                <Link href="/sign-up">{nav("signUp")}</Link>
              </Button>
            ) : null}
          </div>
        }
      />
    );
  }

  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[1fr_17rem]">
      <section>
        <SectionHeading
          title={t("categories")}
          action={
            viewer.user ? (
              <Button asChild size="sm">
                <Link href="/new">{forum("newTopic")}</Link>
              </Button>
            ) : null
          }
        />

        <Suspense fallback={<CategoryListSkeleton />}>
          <Categories viewer={viewer} />
        </Suspense>
      </section>

      {/* A glance at what is happening, not a second column of equal standing: the sidebar
          keeps the narrower measure and drops the rule under its heading, so the eye finishes
          with the categories before it comes here. */}
      <aside>
        <SectionHeading
          title={t("latest")}
          className="border-b-0"
          action={
            <Link
              href="/latest"
              className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {common("showAll")}
            </Link>
          }
        />

        <Suspense fallback={<TopicListSkeleton rows={6} compact />}>
          <LatestTopics viewer={viewer} />
        </Suspense>
      </aside>
    </div>
  );
}
