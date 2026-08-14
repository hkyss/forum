import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/auth/password-forms";
import { Alert, Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Новый пароль" };

export default async function ResetPasswordPage({
  searchParams
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  return (
    <Card className="p-6">
      <h1 className="text-lg font-semibold">Новый пароль</h1>

      {token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <Alert tone="danger" className="mt-4">
          Ссылка неполная или устарела. Запросите восстановление пароля заново.
        </Alert>
      )}
    </Card>
  );
}
