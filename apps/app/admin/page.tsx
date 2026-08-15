import { Settings2 } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminSettingsForm } from "@/components/admin/settings-form";
import { Card } from "@/components/ui/card";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin");
  return { title: t("forumSettings"), robots: { index: false } };
}

export default async function AdminPage() {
  const t = await getTranslations("admin");
  const viewer = await getViewer();
  if (viewer.role !== "admin") notFound();

  const settings = await getSettings();

  return (
    <div className="space-y-4">
      <h1 className="flex items-center gap-2 text-xl font-semibold">
        <Settings2 className="size-5" /> {t("forumSettings")}
      </h1>

      <Card className="p-5">
        <AdminSettingsForm settings={settings} />
      </Card>
    </div>
  );
}
