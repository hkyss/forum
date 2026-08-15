import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TwoFactorForm } from "@/components/auth/two-factor-form";
import { Card } from "@/components/ui/card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("twoFactorTitle") };
}

export default async function TwoFactorPage() {
  const t = await getTranslations("auth");

  return (
    <Card className="p-6">
      <h1 className="font-serif text-xl font-semibold tracking-tight">{t("twoFactorTitle")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t("twoFactorBody")}</p>
      <TwoFactorForm />
    </Card>
  );
}
