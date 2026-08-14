import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/auth/sign-in-form";
import { Card } from "@/components/ui/card";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Вход" };

export default async function SignInPage({
  searchParams
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const viewer = await getViewer();
  if (viewer.user) redirect("/");

  const { next } = await searchParams;
  const settings = await getSettings();

  return (
    <Card className="p-6">
      <h1 className="text-lg font-semibold">Вход на форум</h1>
      <p className="mt-1 text-sm text-muted-foreground">{settings.forumName}</p>

      <SignInForm nextUrl={next ?? "/"} />

      {settings.registrationMode !== "closed" ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Нет учётной записи?{" "}
          <Link href="/sign-up" className="text-primary hover:underline">
            Зарегистрироваться
          </Link>
        </p>
      ) : null}
    </Card>
  );
}
