import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { NewTopicForm } from "@/components/forum/new-topic-form";
import { Alert } from "@/components/ui/card";
import { listCategories } from "@/lib/forum/queries";
import { canCreateTopic, getViewer, silenceReason } from "@/lib/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("forum");
  return { title: t("newTopic") };
}

export default async function NewTopicPage({
  searchParams
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/new");

  const [{ category: preselected }, t, serverErrors] = await Promise.all([
    searchParams,
    getTranslations("forum"),
    getTranslations("serverErrors")
  ]);
  const tree = await listCategories(viewer);

  // A topic can only be started in the categories the viewer's role is allowed to post in.
  const options = tree
    .flatMap((node) => [node, ...node.children])
    .filter((node) => canCreateTopic(viewer, node))
    .map((node) => ({ id: node.id, slug: node.slug, name: node.name, mode: node.mode }));

  const blocked = silenceReason(viewer);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="font-serif text-2xl font-semibold tracking-tight">{t("newTopic")}</h1>

      {blocked ? (
        <Alert tone="warning">{serverErrors(blocked.key, blocked.params)}</Alert>
      ) : options.length === 0 ? (
        <Alert tone="warning">{t("noCategoryToPost")}</Alert>
      ) : (
        <NewTopicForm categories={options} preselected={preselected} />
      )}
    </div>
  );
}
