import { Ticket } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { InviteForm } from "@/components/invites/invite-form";
import { InviteList } from "@/components/invites/invite-list";
import { Alert, Card } from "@/components/ui/card";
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

  const [t, settings, allowance, invites] = await Promise.all([
    getTranslations("invites"),
    getSettings(),
    inviteAllowance(viewer),
    listInvites({ createdById: viewer.user.id })
  ]);

  const staff = viewer.role === "moderator" || viewer.role === "admin";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Ticket className="size-5" /> {t("title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {settings.registrationMode === "invite" ? t("subtitleClosed") : t("subtitleOpen")}
        </p>
      </div>

      <Card className="space-y-4 p-5">
        {allowance.allowed ? (
          <>
            {allowance.left === null ? (
              <p className="text-sm text-muted-foreground">{t("quotaUnlimited")}</p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("quotaLeft", { count: allowance.left })}
              </p>
            )}

            <InviteForm staff={staff} defaultExpiryDays={settings.inviteExpiryDays} />
          </>
        ) : (
          <Alert tone="neutral">{t(`errors.${allowance.reason}`)}</Alert>
        )}
      </Card>

      <InviteList invites={invites} />
    </div>
  );
}
