import { Flag, History, ShieldCheck, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  ApprovePostButton,
  DecideMembershipButtons,
  ResolveReportButtons
} from "@/components/moderation/queue-actions";
import { TimeAgo } from "@/components/forum/time-ago";
import { Badge, Card, EmptyState } from "@/components/ui/card";
import { moderationQueue } from "@/lib/moderation/actions";
import type { ReportTargetType } from "@/lib/moderation/labels";
import { describeTarget } from "@/lib/moderation/target";
import { getViewer } from "@/lib/permissions";
import { truncate } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("moderation"), robots: { index: false } };
}

export default async function ModerationPage() {
  const [t, nav, report] = await Promise.all([
    getTranslations("moderation"),
    getTranslations("nav"),
    getTranslations("report")
  ]);
  const viewer = await getViewer();
  if (viewer.role !== "moderator" && viewer.role !== "admin") notFound();

  const { reports, pending, requests, recent } = await moderationQueue(viewer);

  // A moderator needs to see what is being reported, not a type and an identifier.
  const targets = new Map(
    (
      await Promise.all(
        reports.map(async (item) => {
          const preview = await describeTarget(
            viewer,
            item.targetType as ReportTargetType,
            item.targetId
          );
          return [item.id, preview] as const;
        })
      )
    ).filter(([, preview]) => preview !== null)
  );

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-2xl font-semibold tracking-tight">{nav("moderation")}</h1>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Flag className="size-4" /> {t("reports")}
          {reports.length ? <Badge tone="danger">{reports.length}</Badge> : null}
        </h2>

        <Card className="divide-y divide-border">
          {reports.length === 0 ? (
            <EmptyState title={t("noOpenReports")} className="py-8" />
          ) : (
            reports.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                {/* basis-64: without a basis the text column shrinks to nothing instead of
                    letting the buttons wrap under it on a narrow screen. */}
                <div className="min-w-0 flex-1 basis-64">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <Badge tone="warning">{report(`reasons.${item.reason}`)}</Badge>
                    <span className="text-muted-foreground">
                      {t("onTargetFrom", {
                        target: report(`targets.${item.targetType as ReportTargetType}`),
                        // A bot signs its own findings; a member's name stands for theirs.
                        who: item.botName ?? item.reporterName ?? t("unknown")
                      })}
                    </span>
                    {item.botName ? <Badge tone="outline">{t("fromBot")}</Badge> : null}
                  </p>

                  {targets.get(item.id) ? (
                    <div className="mt-1 rounded-md bg-muted px-3 py-2">
                      {targets.get(item.id)?.href ? (
                        <Link
                          href={targets.get(item.id)!.href!}
                          className="text-sm font-medium hover:text-primary"
                        >
                          {targets.get(item.id)!.title}
                        </Link>
                      ) : (
                        <p className="text-sm font-medium">{targets.get(item.id)!.title}</p>
                      )}
                      {targets.get(item.id)?.excerpt ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {truncate(targets.get(item.id)!.excerpt!, 200)}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">{t("targetGone")}</p>
                  )}

                  {item.details ? <p className="mt-2 text-sm">{item.details}</p> : null}
                  <p className="mt-1 text-xs text-muted-foreground">
                    <TimeAgo date={item.createdAt} />
                  </p>
                </div>

                <ResolveReportButtons reportId={item.id} />
              </div>
            ))
          )}
        </Card>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck className="size-4" /> {t("awaitingReview")}
          {pending.length ? <Badge tone="warning">{pending.length}</Badge> : null}
        </h2>

        <Card className="divide-y divide-border">
          {pending.length === 0 ? (
            <EmptyState title={t("queueEmpty")} className="py-8" />
          ) : (
            pending.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 basis-64">
                  <Link
                    href={`/t/${item.topicSlug}#post-${item.position}`}
                    className="text-sm font-medium hover:text-primary"
                  >
                    {item.topicTitle}
                  </Link>
                  <p className="mt-1 text-sm text-muted-foreground">{truncate(item.body, 200)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.authorName ?? t("unknown")} · <TimeAgo date={item.createdAt} />
                  </p>
                </div>

                <ApprovePostButton postId={item.id} />
              </div>
            ))
          )}
        </Card>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <UserPlus className="size-4" /> {t("membershipRequests")}
          {requests.length ? <Badge tone="warning">{requests.length}</Badge> : null}
        </h2>

        <Card className="divide-y divide-border">
          {requests.length === 0 ? (
            <EmptyState title={t("noRequests")} className="py-8" />
          ) : (
            requests.map((item) => (
              <div key={item.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                    <span>
                      {item.name}{" "}
                      <span className="font-normal text-muted-foreground">@{item.username}</span>
                    </span>
                    {/* An unconfirmed address is worth seeing before letting someone in: it
                        is the one thing about them nobody has checked. */}
                    {item.emailVerified ? null : (
                      <Badge tone="outline">{t("emailUnconfirmed")}</Badge>
                    )}
                  </p>

                  {item.note ? (
                    <p className="mt-1 rounded-md bg-muted px-3 py-2 text-sm">
                      {truncate(item.note, 400)}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">{t("noNote")}</p>
                  )}

                  <p className="mt-1 text-xs text-muted-foreground">
                    <TimeAgo date={item.createdAt} />
                  </p>
                </div>

                <DecideMembershipButtons userId={item.userId} />
              </div>
            ))
          )}
        </Card>
      </section>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <History className="size-4" /> {t("auditLog")}
        </h2>

        <Card className="divide-y divide-border text-sm">
          {recent.length === 0 ? (
            <EmptyState title={t("noActions")} className="py-8" />
          ) : (
            recent.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
                <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{item.action}</code>
                <span className="text-muted-foreground">
                  {item.actorName ?? t("system")}
                  {item.reason ? ` — ${item.reason}` : ""}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">
                  <TimeAgo date={item.createdAt} />
                </span>
              </div>
            ))
          )}
        </Card>
      </section>
    </div>
  );
}
