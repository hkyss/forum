import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/settings/profile-form";
import { AvatarUpload } from "@/components/settings/avatar-upload";
import { Card, Separator } from "@/components/ui/card";
import { db } from "@/lib/db";
import { user } from "@/lib/db/schema";
import { getViewer } from "@/lib/permissions";

export const metadata: Metadata = { title: "Настройки" };

export default async function SettingsPage() {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/settings");

  const [me] = await db.select().from(user).where(eq(user.id, viewer.user.id)).limit(1);
  if (!me) redirect("/sign-in");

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
    </div>
  );
}
