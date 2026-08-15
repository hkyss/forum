import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeading } from "@/components/forum/page-heading";
import { ProfileForm } from "@/components/settings/profile-form";
import { AvatarUpload } from "@/components/settings/avatar-upload";
import { MailForm } from "@/components/settings/mail-form";
import { PushForm } from "@/components/settings/push-form";
import { Separator } from "@/components/ui/card";
import { FormSection } from "@/components/ui/form-layout";
import { db } from "@/lib/db";
import { digestPreference, notificationPreference, user } from "@/lib/db/schema";
import { env, pushEnabled } from "@/lib/env";
import { getViewer } from "@/lib/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("settings"), robots: { index: false } };
}

export default async function SettingsPage() {
  const [viewer, t, nav] = await Promise.all([
    getViewer(),
    getTranslations("settings"),
    getTranslations("nav")
  ]);
  if (!viewer.user) redirect("/sign-in?next=/settings");

  const [me] = await db.select().from(user).where(eq(user.id, viewer.user.id)).limit(1);
  if (!me) redirect("/sign-in");

  const [digest] = await db
    .select()
    .from(digestPreference)
    .where(eq(digestPreference.userId, me.id))
    .limit(1);

  // A missing row means the defaults, not "off": mail about replies is on until the person
  // turns it off.
  const [mailPreference] = await db
    .select({ email: notificationPreference.email })
    .from(notificationPreference)
    .where(eq(notificationPreference.userId, me.id))
    .limit(1);

  return (
    <div>
      <PageHeading title={nav("settings")} />

      <div>
        <FormSection title={t("sections.profile")} description={t("sections.profileHint")}>
          <AvatarUpload name={me.name} image={me.image} />

          <Separator />

          <ProfileForm
            profile={{
              name: me.name,
              username: me.username,
              bio: me.bio ?? "",
              website: me.website ?? "",
              location: me.location ?? "",
              signature: me.signature ?? "",
              locale: me.locale === "ru" ? "ru" : "en",
              timezone: me.timezone
            }}
          />
        </FormSection>

        <FormSection
          title={t("sections.notifications")}
          description={t("writesTo", { email: me.email })}
        >
          <MailForm
            preferences={{
              emailNotifications: mailPreference?.email ?? true,
              digestEnabled: digest?.enabled ?? true,
              digestFrequency: digest?.frequency === "daily" ? "daily" : "weekly"
            }}
          />

          {/* An installation with no VAPID keys has no push channel at all, and a switch that
              cannot do anything is worse than no switch. */}
          {pushEnabled() ? (
            <>
              <Separator />
              <PushForm vapidPublicKey={env().VAPID_PUBLIC_KEY as string} />
            </>
          ) : null}
        </FormSection>
      </div>
    </div>
  );
}
