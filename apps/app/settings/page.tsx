import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ProfileForm } from "@/components/settings/profile-form";
import { AvatarUpload } from "@/components/settings/avatar-upload";
import { MailForm } from "@/components/settings/mail-form";
import { PushForm } from "@/components/settings/push-form";
import { Card, Separator } from "@/components/ui/card";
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
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-serif text-2xl font-semibold tracking-tight">{nav("settings")}</h1>

      <Card className="space-y-5 p-5">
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
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-medium">{t("mail")}</h2>
        <p className="mt-1 mb-4 text-xs text-muted-foreground">
          {t("writesTo", { email: me.email })}
        </p>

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
            <Separator className="my-5" />
            <PushForm vapidPublicKey={env().VAPID_PUBLIC_KEY as string} />
          </>
        ) : null}
      </Card>
    </div>
  );
}
