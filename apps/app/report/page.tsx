import { Flag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ReportForm } from "@/components/moderation/report-form";
import { Alert, Card } from "@/components/ui/card";
import { FormPage } from "@/components/ui/form-layout";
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
      <FormPage title={t("title")}>
        <Alert tone="warning">{t("noTarget")}</Alert>
      </FormPage>
    );
  }

  const preview = await describeTarget(viewer, target, id);

  return (
    <FormPage
      title={
        <span className="flex items-center gap-2">
          <Flag className="size-5" /> {t("headingFor", { target: t(`targets.${target}`) })}
        </span>
      }
      // What is being reported stands beside the form, not above it: a moderator's copy of the
      // complaint is only as good as what the person was looking at while they wrote it.
      aside={
        preview ? (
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

            <p className="text-xs text-muted-foreground">{t("privacyNote")}</p>
          </>
        ) : null
      }
    >
      {!preview ? (
        <Alert tone="warning">{t("targetMissing")}</Alert>
      ) : (
        <Card className="p-5">
          <ReportForm targetType={target} targetId={id} backHref={preview.href ?? "/"} />
        </Card>
      )}
    </FormPage>
  );
}
