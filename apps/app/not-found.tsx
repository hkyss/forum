import { Compass } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/card";

/**
 * Without this file Next answers a wrong address with a page of its own: English whatever the
 * catalogue says, set in a typeface the forum does not use, and with no way back into it. A
 * mistyped link is an ordinary thing that happens to a reader, so it is answered by an
 * ordinary page of the forum.
 */
export default async function NotFound() {
  const [t, nav] = await Promise.all([getTranslations("notFound"), getTranslations("nav")]);

  return (
    <EmptyState
      icon={<Compass className="size-10" />}
      title={t("title")}
      description={t("body")}
      action={
        <Button asChild>
          <Link href="/">{nav("home")}</Link>
        </Button>
      }
    />
  );
}
