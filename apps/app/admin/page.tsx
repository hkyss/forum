import { Settings2 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminSettingsForm } from "@/components/admin/settings-form";
import { Card } from "@/components/ui/card";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Настройки форума" };

export default async function AdminPage() {
  const viewer = await getViewer();
  if (viewer.role !== "admin") notFound();

  const settings = await getSettings();

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="flex items-center gap-2 text-xl font-semibold">
        <Settings2 className="size-5" /> Настройки форума
      </h1>

      <Card className="p-5">
        <AdminSettingsForm settings={settings} />
      </Card>
    </div>
  );
}
