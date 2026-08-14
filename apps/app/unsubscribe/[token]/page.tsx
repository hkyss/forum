import { BellOff, CheckCircle2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Card } from "@/components/ui/card";
import { unsubscribeByToken } from "@/lib/notifications/digest";

export const metadata: Metadata = { title: "Отписка", robots: { index: false } };

type Props = { params: Promise<{ token: string }> };

/**
 * Ссылка из письма. Отписка срабатывает при открытии страницы, без входа и без
 * подтверждения: человек уже нажал «отписаться» в почте, и требовать от него
 * пароля ради этого — издевательство. Токен постоянный, поэтому старые письма
 * продолжают работать.
 */
export default async function UnsubscribePage({ params }: Props) {
  const { token } = await params;
  const result = await unsubscribeByToken(token);

  return (
    <div className="mx-auto max-w-md py-8">
      <Card className="p-6 text-center">
        {result.ok ? (
          <>
            <CheckCircle2 className="mx-auto size-10 text-success" />
            <h1 className="mt-3 text-lg font-semibold">Письма отключены</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              На {result.email} больше не придут уведомления и сводки. Уведомления в самом форуме
              продолжат приходить.
            </p>
            <p className="mt-4 text-sm">
              <Link href="/settings" className="text-primary hover:underline">
                Вернуть письма в настройках
              </Link>
            </p>
          </>
        ) : (
          <>
            <BellOff className="mx-auto size-10 text-muted-foreground" />
            <h1 className="mt-3 text-lg font-semibold">Ссылка не подошла</h1>
            <Alert tone="warning" className="mt-4 text-left">
              Возможно, она устарела или учётной записи больше нет. Настроить письма можно в
              профиле.
            </Alert>
          </>
        )}
      </Card>
    </div>
  );
}
