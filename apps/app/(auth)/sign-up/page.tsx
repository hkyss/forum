import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { Alert, Card } from "@/components/ui/card";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Регистрация" };

export default async function SignUpPage() {
  const viewer = await getViewer();
  if (viewer.user) redirect("/");

  const settings = await getSettings();

  if (settings.registrationMode === "closed") {
    return (
      <Card className="p-6">
        <h1 className="text-lg font-semibold">Регистрация закрыта</h1>
        <Alert tone="warning" className="mt-4">
          Администратор форума временно не принимает новых участников.
        </Alert>
      </Card>
    );
  }

  return (
    <Card className="p-6">
      <h1 className="text-lg font-semibold">Регистрация</h1>
      <p className="mt-1 text-sm text-muted-foreground">{settings.forumName}</p>

      {settings.registrationMode === "invite" ? (
        <Alert tone="neutral" className="mt-4">
          Форум закрытый: нужен код приглашения от участника.
        </Alert>
      ) : null}

      {settings.registrationMode === "approval" ? (
        <Alert tone="neutral" className="mt-4">
          Заявку рассмотрит администратор. До одобрения писать будет нельзя.
        </Alert>
      ) : null}

      <SignUpForm requireInvite={settings.registrationMode === "invite"} />

      <p className="mt-4 text-sm text-muted-foreground">
        Уже зарегистрированы?{" "}
        <Link href="/sign-in" className="text-primary hover:underline">
          Войти
        </Link>
      </p>
    </Card>
  );
}
