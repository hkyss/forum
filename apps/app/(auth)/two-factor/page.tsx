import type { Metadata } from "next";
import { TwoFactorForm } from "@/components/auth/two-factor-form";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Двухфакторное подтверждение" };

export default function TwoFactorPage() {
  return (
    <Card className="p-6">
      <h1 className="text-lg font-semibold">Двухфакторное подтверждение</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Введите код из приложения-аутентификатора.
      </p>
      <TwoFactorForm />
    </Card>
  );
}
