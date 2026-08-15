import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SignInForm } from "@/components/auth/sign-in-form";
import { Card } from "@/components/ui/card";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth");
  return { title: t("signInTitle") };
}

export default async function SignInPage({
  searchParams
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const viewer = await getViewer();
  if (viewer.user) redirect("/");

  const [{ next }, settings, t] = await Promise.all([
    searchParams,
    getSettings(),
    getTranslations("auth")
  ]);

  return (
    <Card className="p-6">
      <h1 className="font-serif text-xl font-semibold tracking-tight">{t("signInHeading")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{settings.forumName}</p>

      <SignInForm nextUrl={next ?? "/"} />

      {settings.registrationMode !== "closed" ? (
        <p className="mt-5 text-sm text-muted-foreground">
          {t("noAccount")}{" "}
          <Link href="/sign-up" className="underline underline-offset-4 hover:text-foreground">
            {t("signUp")}
          </Link>
        </p>
      ) : null}
    </Card>
  );
}
