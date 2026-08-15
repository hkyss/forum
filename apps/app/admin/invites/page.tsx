import { Ticket } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { InviteForm } from "@/components/invites/invite-form";
import { InviteList } from "@/components/invites/invite-list";
import { Alert } from "@/components/ui/card";
import { FormSection } from "@/components/ui/form-layout";
import { listInvites } from "@/lib/invites";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invites");
  return { title: t("adminTitle") };
}

/**
 * Every invite on the forum, whoever issued it. The admin needs the whole list
 * rather than their own: the question here is who is bringing people in, and
 * that cannot be answered from one person's codes.
 */
export default async function AdminInvitesPage() {
  const viewer = await getViewer();
  if (viewer.role !== "admin") notFound();

  const [t, settings, invites] = await Promise.all([
    getTranslations("invites"),
    getSettings(),
    listInvites()
  ]);

  return (
    <div>
      <div className="space-y-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Ticket className="size-5" /> {t("adminTitle")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("adminSubtitle")}</p>
        </div>

        {settings.registrationMode !== "invite" ? (
          <Alert tone="warning">{t("adminModeHint")}</Alert>
        ) : null}
      </div>

      <FormSection title={t("form.title")}>
        <InviteForm staff defaultExpiryDays={settings.inviteExpiryDays} />
      </FormSection>

      <div className="border-t border-border pt-8">
        <InviteList invites={invites} showAuthor />
      </div>
    </div>
  );
}
