import { Mail } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { EmailSettingsForm } from "@/components/admin/email-settings-form";
import { FilterNav } from "@/components/forum/filter-nav";
import { Pagination } from "@/components/forum/pagination";
import { TimeAgo } from "@/components/forum/time-ago";
import { Button } from "@/components/ui/button";
import { Alert, Badge, Card, EmptyState, Separator } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { countEmailsByKind, countEmailsByState, listEmailLog } from "@/lib/admin/email";
import { EMAIL_KINDS, EMAIL_STATES, type EmailKind, type EmailState } from "@/lib/db/schema";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("adminEmail");
  return { title: t("title"), robots: { index: false } };
}

const STATE_TONE: Record<EmailState, "neutral" | "success" | "warning" | "danger"> = {
  queued: "neutral",
  sent: "success",
  blocked: "warning",
  failed: "danger"
};

/**
 * Every letter the forum has written, and the two controls over whether it writes at all.
 * They sit on one page on purpose: the first question after turning sending off is what was
 * suppressed, and the answer is directly underneath.
 */
export default async function AdminEmailPage({
  searchParams
}: {
  searchParams: Promise<{ page?: string; state?: string; kind?: string; q?: string }>;
}) {
  const viewer = await getViewer();
  if (viewer.role !== "admin") notFound();

  const { page: pageParam, state: stateParam, kind: kindParam, q } = await searchParams;

  const state = EMAIL_STATES.find((value) => value === stateParam);
  const kind = EMAIL_KINDS.find((value) => value === kindParam);
  const recipient = q?.trim() || undefined;
  const page = Math.max(1, Number(pageParam ?? 1) || 1);

  const [t, settings, counts, byKind, log] = await Promise.all([
    getTranslations("adminEmail"),
    getSettings(),
    countEmailsByState(),
    countEmailsByKind(),
    listEmailLog({ page, state, kind, recipient })
  ]);

  const hrefFor = (next: { state?: EmailState; kind?: EmailKind; page?: number }) =>
    `/admin/email?${new URLSearchParams({
      ...(next.state ? { state: next.state } : {}),
      ...(next.kind ? { kind: next.kind } : {}),
      ...(recipient ? { q: recipient } : {}),
      ...(next.page && next.page > 1 ? { page: String(next.page) } : {})
    })}`;

  const tabs = [
    { href: hrefFor({ kind }), label: `${t("states.all")} · ${counts.all}`, active: !state },
    ...EMAIL_STATES.map((value) => ({
      href: hrefFor({ state: value, kind }),
      label: `${t(`states.${value}`)} · ${counts[value]}`,
      active: state === value
    }))
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Mail className="size-5" /> {t("title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      {!settings.emailEnabled ? <Alert tone="warning">{t("disabledNotice")}</Alert> : null}
      {settings.emailEnabled && settings.emailAllowlist.length > 0 ? (
        <Alert tone="warning">
          {t("allowlistNotice", { count: settings.emailAllowlist.length })}
        </Alert>
      ) : null}

      <Card className="p-5">
        <EmailSettingsForm settings={settings} />
      </Card>

      <Card className="p-5">
        <h2 className="text-base font-semibold">{t("lastDay")}</h2>
        {byKind.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">{t("lastDayEmpty")}</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {byKind.map((row) => (
              <li key={row.kind}>
                <span className="font-medium">{row.value}</span>{" "}
                <span className="text-muted-foreground">{t(`kinds.${row.kind}`)}</span>
              </li>
            ))}
          </ul>
        )}

        <Separator className="my-4" />

        {/* A plain GET form: filtering a log is a link to a filtered log, and it should keep
            working without JavaScript, like the rest of the reading side of the forum. */}
        <form method="get" className="flex flex-wrap items-end gap-2">
          {state ? <input type="hidden" name="state" value={state} /> : null}
          <Select
            name="kind"
            defaultValue={kind ?? ""}
            aria-label={t("kindFilter")}
            className="w-auto"
          >
            <option value="">{t("kinds.all")}</option>
            {EMAIL_KINDS.map((value) => (
              <option key={value} value={value}>
                {t(`kinds.${value}`)}
              </option>
            ))}
          </Select>
          <Input
            name="q"
            defaultValue={recipient ?? ""}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            className="max-w-72"
          />
          <Button type="submit" variant="outline">
            {t("search")}
          </Button>
        </form>
      </Card>

      <FilterNav items={tabs} />

      {log.items.length === 0 ? (
        <Card>
          <EmptyState
            title={t("empty")}
            description={state || kind || recipient ? t("emptyHint") : t("emptyNothingYet")}
          />
        </Card>
      ) : (
        <Card className="divide-y divide-border">
          {log.items.map((row) => (
            <div key={row.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3">
              {/* basis-64: the subject column has to keep a width of its own, or the state and
                  the time end up alone on a line of a narrow screen. */}
              <div className="min-w-0 flex-1 basis-64">
                <p className="truncate text-sm font-medium">{row.subject}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="break-all">{row.recipient}</span>
                  <Badge tone="outline">{t(`kinds.${row.kind}`)}</Badge>
                </p>
              </div>

              <div className="flex items-center gap-3">
                {row.reason ? (
                  <span className="text-xs text-muted-foreground" title={row.reason}>
                    {isBlockReason(row.reason) ? t(`reasons.${row.reason}`) : row.reason}
                  </span>
                ) : null}
                <Badge tone={STATE_TONE[row.state]}>{t(`states.${row.state}`)}</Badge>
                <TimeAgo date={row.createdAt} className="text-xs text-muted-foreground" />
              </div>
            </div>
          ))}
        </Card>
      )}

      <Pagination
        page={log.page}
        pageCount={log.pageCount}
        hrefFor={(value) => hrefFor({ state, kind, page: value })}
      />
    </div>
  );
}

/** A reason the forum itself wrote down, as opposed to the words of the mail server. */
function isBlockReason(reason: string): reason is "disabled" | "not_allowlisted" {
  return reason === "disabled" || reason === "not_allowlisted";
}
