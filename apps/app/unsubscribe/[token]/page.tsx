import { BellOff, CheckCircle2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Alert, Card } from "@/components/ui/card";
import { unsubscribeByToken } from "@/lib/notifications/digest";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("unsubscribe");
  return { title: t("title"), robots: { index: false } };
}

type Props = { params: Promise<{ token: string }> };

/**
 * A link from an email. Unsubscribing happens on opening the page, with no sign-in and no
 * confirmation: the person already pressed "unsubscribe" in their mail client, and demanding
 * a password for that is an insult. The token is permanent, so old letters keep working.
 */
export default async function UnsubscribePage({ params }: Props) {
  const [{ token }, t] = await Promise.all([params, getTranslations("unsubscribe")]);
  const result = await unsubscribeByToken(token);

  return (
    <div className="mx-auto max-w-md py-8">
      <Card className="p-6 text-center">
        {result.ok ? (
          <>
            <CheckCircle2 className="mx-auto size-10 text-success" />
            <h1 className="mt-3 font-serif text-xl font-semibold">{t("done")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {t("doneBody", { email: result.email ?? "" })}
            </p>
            <p className="mt-4 text-sm">
              <Link href="/settings" className="text-primary hover:underline">
                {t("restore")}
              </Link>
            </p>
          </>
        ) : (
          <>
            <BellOff className="mx-auto size-10 text-muted-foreground" />
            <h1 className="mt-3 font-serif text-xl font-semibold">{t("badLink")}</h1>
            <Alert tone="warning" className="mt-4 text-left">
              {t("badLinkBody")}
            </Alert>
          </>
        )}
      </Card>
    </div>
  );
}
