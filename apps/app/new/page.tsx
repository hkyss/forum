import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NewTopicForm } from "@/components/forum/new-topic-form";
import { Alert } from "@/components/ui/card";
import { listCategories } from "@/lib/forum/queries";
import { canCreateTopic, getViewer, silenceReason } from "@/lib/permissions";

export const metadata: Metadata = { title: "Новая тема" };

export default async function NewTopicPage({
  searchParams
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/new");

  const { category: preselected } = await searchParams;
  const tree = await listCategories(viewer);

  // Тему можно завести только в тех категориях, где это разрешено роли.
  const options = tree
    .flatMap((node) => [node, ...node.children])
    .filter((node) => canCreateTopic(viewer, node))
    .map((node) => ({ slug: node.slug, name: node.name, mode: node.mode }));

  const blocked = silenceReason(viewer);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">Новая тема</h1>

      {blocked ? (
        <Alert tone="warning">{blocked}</Alert>
      ) : options.length === 0 ? (
        <Alert tone="warning">Нет ни одной категории, где вам разрешено создавать темы.</Alert>
      ) : (
        <NewTopicForm categories={options} preselected={preselected} />
      )}
    </div>
  );
}
