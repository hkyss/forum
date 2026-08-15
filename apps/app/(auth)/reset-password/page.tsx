import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ResetPasswordForm } from "@/components/auth/password-forms";
import { Alert, Card } from "@/components/ui/card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("resetTitle") };
}

export default async function ResetPasswordPage({
  searchParams
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ token }, t] = await Promise.all([searchParams, getTranslations("auth")]);

  return (
    <Card className="p-6">
      <h1 className="font-serif text-xl font-semibold tracking-tight">{t("resetTitle")}</h1>

      {token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <Alert tone="danger" className="mt-4">
          {t("resetTokenMissing")}
        </Alert>
      )}
    </Card>
  );
}
