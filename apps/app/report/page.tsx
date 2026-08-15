import { Flag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ReportForm } from "@/components/moderation/report-form";
import { Alert, Card } from "@/components/ui/card";
import type { ReportTargetType } from "@/lib/moderation/labels";
import { describeTarget } from "@/lib/moderation/target";
import { getViewer } from "@/lib/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("report");
  return { title: t("title"), robots: { index: false } };
}

const TYPES: ReportTargetType[] = ["post", "topic", "user"];

function isTargetType(value: string | undefined): value is ReportTargetType {
  return TYPES.includes(value as ReportTargetType);
}

export default async function ReportPage({
  searchParams
}: {
  searchParams: Promise<{ target?: string; id?: string }>;
}) {
  const [{ target, id }, viewer, t] = await Promise.all([
    searchParams,
    getViewer(),
    getTranslations("report")
  ]);

  if (!viewer.user) {
    redirect(`/sign-in?next=${encodeURIComponent(`/report?target=${target}&id=${id}`)}`);
  }

  if (!isTargetType(target) || !id) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card className="p-5">
          <h1 className="font-serif text-xl font-semibold">{t("title")}</h1>
          <Alert tone="warning" className="mt-4">
            {t("noTarget")}
          </Alert>
        </Card>
      </div>
    );
  }

  const preview = await describeTarget(viewer, target, id);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="flex items-center gap-2 font-serif text-2xl font-semibold tracking-tight">
        <Flag className="size-5" /> {t("headingFor", { target: t(`targets.${target}`) })}
      </h1>

      {!preview ? (
        <Card className="p-5">
          <Alert tone="warning">{t("targetMissing")}</Alert>
        </Card>
      ) : (
        <>
          <Card className="p-4">
            <p className="text-sm font-medium">{preview.title}</p>
            {preview.excerpt ? (
              <p className="mt-1 text-sm text-muted-foreground">{preview.excerpt}</p>
            ) : null}
            {preview.href ? (
              <Link
                href={preview.href}
                className="mt-2 inline-block text-sm text-primary hover:underline"
              >
                {t("open")}
              </Link>
            ) : null}
          </Card>

          <Card className="p-5">
            <ReportForm targetType={target} targetId={id} backHref={preview.href ?? "/"} />
          </Card>

          <p className="text-xs text-muted-foreground">{t("privacyNote")}</p>
        </>
      )}
    </div>
  );
}
