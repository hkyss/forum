import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { NewConversationForm } from "@/components/messages/new-conversation-form";
import { Alert, Card } from "@/components/ui/card";
import { getViewer, silenceReason } from "@/lib/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("messages");
  return { title: t("newMessage"), robots: { index: false } };
}

export default async function NewConversationPage({
  searchParams
}: {
  searchParams: Promise<{ to?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/messages/new");

  const [{ to }, t] = await Promise.all([searchParams, getTranslations("messages")]);
  const serverErrors = await getTranslations("serverErrors");
  const blocked = silenceReason(viewer);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-serif text-2xl font-semibold tracking-tight">{t("newMessage")}</h1>

      {blocked ? (
        <Alert tone="warning">{serverErrors(blocked.key, blocked.params)}</Alert>
      ) : (
        <Card className="p-5">
          <NewConversationForm initialRecipient={to ?? ""} />
        </Card>
      )}
    </div>
  );
}
