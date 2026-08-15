import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { Alert, Card } from "@/components/ui/card";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("signUpTitle") };
}

export default async function SignUpPage({
  searchParams
}: {
  searchParams: Promise<{ invite?: string }>;
}) {
  const viewer = await getViewer();
  if (viewer.user) redirect("/");

  const [settings, { invite }, t] = await Promise.all([
    getSettings(),
    searchParams,
    getTranslations("auth")
  ]);

  if (settings.registrationMode === "closed") {
    return (
      <Card className="p-6">
        <h1 className="font-serif text-xl font-semibold tracking-tight">
          {t("registrationClosed")}
        </h1>
        <Alert tone="warning" className="mt-4">
          {t("registrationClosedBody")}
        </Alert>
      </Card>
    );
  }

  return (
    <Card className="p-6">
      {/* The name of the forum is on the page already, beside the card. */}
      <h1 className="font-serif text-xl font-semibold tracking-tight">{t("signUpTitle")}</h1>

      {settings.registrationMode === "invite" ? (
        <Alert tone="neutral" className="mt-4">
          {invite ? t("inviteAccepted") : t("inviteRequired")}
        </Alert>
      ) : null}

      {settings.registrationMode === "approval" ? (
        <Alert tone="neutral" className="mt-4">
          {t("approvalNotice")}
        </Alert>
      ) : null}

      <SignUpForm
        requireInvite={settings.registrationMode === "invite"}
        askNote={settings.registrationMode === "approval"}
        defaultInvite={invite ?? ""}
      />

      <p className="mt-5 text-sm text-muted-foreground">
        {t("haveAccount")}{" "}
        <Link href="/sign-in" className="underline underline-offset-4 hover:text-foreground">
          {t("signInTitle")}
        </Link>
      </p>
    </Card>
  );
}
