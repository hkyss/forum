import { Flag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ReportForm } from "@/components/moderation/report-form";
import { Alert, Card } from "@/components/ui/card";
import { TARGET_LABEL, type ReportTargetType } from "@/lib/moderation/labels";
import { describeTarget } from "@/lib/moderation/target";
import { getViewer } from "@/lib/permissions";

export const metadata: Metadata = { title: "Жалоба", robots: { index: false } };

const TYPES: ReportTargetType[] = ["post", "topic", "user"];

function isTargetType(value: string | undefined): value is ReportTargetType {
  return TYPES.includes(value as ReportTargetType);
}

export default async function ReportPage({
  searchParams
}: {
  searchParams: Promise<{ target?: string; id?: string }>;
}) {
  const { target, id } = await searchParams;
  const viewer = await getViewer();

  if (!viewer.user) {
    redirect(`/sign-in?next=${encodeURIComponent(`/report?target=${target}&id=${id}`)}`);
  }

  if (!isTargetType(target) || !id) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card className="p-5">
          <h1 className="text-lg font-semibold">Жалоба</h1>
          <Alert tone="warning" className="mt-4">
            Не указано, на что жалуетесь. Пожаловаться можно кнопкой под сообщением.
          </Alert>
        </Card>
      </div>
    );
  }

  const preview = await describeTarget(viewer, target, id);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="flex items-center gap-2 text-xl font-semibold">
        <Flag className="size-5" /> Пожаловаться на {TARGET_LABEL[target]}
      </h1>

      {!preview ? (
        <Card className="p-5">
          <Alert tone="warning">
            Не удалось найти то, на что вы жалуетесь. Возможно, это уже удалили или оно вам
            недоступно.
          </Alert>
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
                Открыть
              </Link>
            ) : null}
          </Card>

          <Card className="p-5">
            <ReportForm targetType={target} targetId={id} backHref={preview.href ?? "/"} />
          </Card>

          <p className="text-xs text-muted-foreground">
            Жалобу видят только модераторы. Автору не сообщается, кто пожаловался.
          </p>
        </>
      )}
    </div>
  );
}
