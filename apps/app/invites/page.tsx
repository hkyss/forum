import { Ticket } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeading } from "@/components/forum/page-heading";
import { InviteForm } from "@/components/invites/invite-form";
import { InviteList } from "@/components/invites/invite-list";
import { Alert } from "@/components/ui/card";
import { FormSection } from "@/components/ui/form-layout";
import { inviteAllowance, listInvites } from "@/lib/invites";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invites");
  return { title: t("title") };
}

/**
 * A member's own invites. The page exists whatever the registration mode: a
 * code issued while the forum is open still works when it closes, and the list
 * of who was brought in outlives the setting either way.
 */
export default async function InvitesPage() {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/invites");

  const [t, serverErrors, settings, allowance, invites] = await Promise.all([
    getTranslations("invites"),
    getTranslations("serverErrors"),
    getSettings(),
    inviteAllowance(viewer),
    listInvites({ createdById: viewer.user.id })
  ]);

  const staff = viewer.role === "moderator" || viewer.role === "admin";

  return (
    <div>
      <PageHeading
        title={
          <span className="flex items-center gap-2">
            <Ticket className="size-5" /> {t("title")}
          </span>
        }
        description={
          settings.registrationMode === "invite" ? t("subtitleClosed") : t("subtitleOpen")
        }
      />

      <FormSection
        title={t("form.title")}
        description={
          allowance.allowed
            ? allowance.left === null
              ? t("quotaUnlimited")
              : t("quotaLeft", { count: allowance.left })
            : undefined
        }
        className="border-t-0"
      >
        {allowance.allowed ? (
          <InviteForm staff={staff} defaultExpiryDays={settings.inviteExpiryDays} />
        ) : (
          <Alert tone="neutral">
            {serverErrors(allowance.reason.key, allowance.reason.params)}
          </Alert>
        )}
      </FormSection>

      <div className="border-t border-border pt-8">
        <InviteList invites={invites} />
      </div>
    </div>
  );
}
