import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NewConversationForm } from "@/components/messages/new-conversation-form";
import { Alert, Card } from "@/components/ui/card";
import { getViewer, silenceReason } from "@/lib/permissions";

export const metadata: Metadata = { title: "Новое сообщение" };

export default async function NewConversationPage({
  searchParams
}: {
  searchParams: Promise<{ to?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/messages/new");

  const { to } = await searchParams;
  const blocked = silenceReason(viewer);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">Новое сообщение</h1>

      {blocked ? (
        <Alert tone="warning">{blocked}</Alert>
      ) : (
        <Card className="p-5">
          <NewConversationForm initialRecipient={to ?? ""} />
        </Card>
      )}
    </div>
  );
}
