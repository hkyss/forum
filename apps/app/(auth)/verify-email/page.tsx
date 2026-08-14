import type { Metadata } from "next";
import { MailCheck } from "lucide-react";
import { ResendVerification } from "@/components/auth/resend-verification";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Подтвердите почту" };

export default async function VerifyEmailPage({
  searchParams
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;

  return (
    <Card className="p-6 text-center">
      <MailCheck className="mx-auto size-10 text-primary" />
      <h1 className="mt-3 text-lg font-semibold">Подтвердите адрес почты</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {email ? (
          <>
            Мы отправили письмо на <strong>{email}</strong>. Перейдите по ссылке из него, чтобы
            начать писать на форуме.
          </>
        ) : (
          "Мы отправили письмо со ссылкой подтверждения. Перейдите по ней, чтобы начать писать."
        )}
      </p>

      {email ? <ResendVerification email={email} /> : null}
    </Card>
  );
}
