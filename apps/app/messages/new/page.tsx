import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { NewConversationForm } from "@/components/messages/new-conversation-form";
import { Alert, Card } from "@/components/ui/card";
import { FormPage } from "@/components/ui/form-layout";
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
    <FormPage title={t("newMessage")} description={t("emptyHint")}>
      {blocked ? (
        <Alert tone="warning">{serverErrors(blocked.key, blocked.params)}</Alert>
      ) : (
        <Card className="p-5">
          <NewConversationForm initialRecipient={to ?? ""} />
        </Card>
      )}
    </FormPage>
  );
}
