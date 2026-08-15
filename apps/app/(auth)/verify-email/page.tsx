import type { Metadata } from "next";
import { MailCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { ResendVerification } from "@/components/auth/resend-verification";
import { Card } from "@/components/ui/card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("verifyEmailTitle") };
}

export default async function VerifyEmailPage({
  searchParams
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const [{ email }, t] = await Promise.all([searchParams, getTranslations("auth")]);

  return (
    <Card className="p-6 text-center">
      <MailCheck className="mx-auto size-9 text-muted-foreground" />
      <h1 className="mt-3 font-serif text-xl font-semibold tracking-tight">{t("verifyHeading")}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {email ? t("verifyEmailBody", { email }) : t("verifyBodyNoEmail")}
      </p>

      {email ? <ResendVerification email={email} /> : null}
    </Card>
  );
}
