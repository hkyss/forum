import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/password-forms";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Восстановление пароля" };

export default function ForgotPasswordPage() {
  return (
    <Card className="p-6">
      <h1 className="text-lg font-semibold">Восстановление пароля</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Пришлём ссылку для смены пароля на указанный адрес.
      </p>
      <ForgotPasswordForm />
    </Card>
  );
}
