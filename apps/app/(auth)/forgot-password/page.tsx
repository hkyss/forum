import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ForgotPasswordForm } from "@/components/auth/password-forms";
import { Card } from "@/components/ui/card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("forgotTitle") };
}

export default async function ForgotPasswordPage() {
  const t = await getTranslations("auth");

  return (
    <Card className="p-6">
      <h1 className="font-serif text-xl font-semibold tracking-tight">{t("forgotTitle")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t("forgotBody")}</p>
      <ForgotPasswordForm />
    </Card>
  );
}
