import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/settings/profile-form";
import { AvatarUpload } from "@/components/settings/avatar-upload";
import { MailForm } from "@/components/settings/mail-form";
import { Card, Separator } from "@/components/ui/card";
import { db } from "@/lib/db";
import { digestPreference, notificationPreference, user } from "@/lib/db/schema";
import { getViewer } from "@/lib/permissions";

export const metadata: Metadata = { title: "Настройки" };

export default async function SettingsPage() {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/settings");

  const [me] = await db.select().from(user).where(eq(user.id, viewer.user.id)).limit(1);
  if (!me) redirect("/sign-in");

  const [digest] = await db
    .select()
    .from(digestPreference)
    .where(eq(digestPreference.userId, me.id))
    .limit(1);

  // Отсутствие строки означает значения по умолчанию, а не выключено:
  // письма об ответах включены, пока человек их не отключил.
  const [mailPreference] = await db
    .select({ email: notificationPreference.email })
    .from(notificationPreference)
    .where(eq(notificationPreference.userId, me.id))
    .limit(1);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">Настройки</h1>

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
            locale: me.locale === "en" ? "en" : "ru",
            timezone: me.timezone
          }}
        />
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-medium">Письма</h2>
        <p className="mb-4 mt-1 text-xs text-muted-foreground">Форум пишет на {me.email}.</p>

        <MailForm
          preferences={{
            emailNotifications: mailPreference?.email ?? true,
            digestEnabled: digest?.enabled ?? true,
            digestFrequency: digest?.frequency === "daily" ? "daily" : "weekly"
          }}
        />
      </Card>
    </div>
  );
}
