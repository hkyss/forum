"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000_000],
  ["month", 2_592_000_000],
  ["week", 604_800_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000]
];

function relative(date: Date, locale: string, justNow: string): string {
  const diff = date.getTime() - Date.now();
  const abs = Math.abs(diff);

  if (abs < 45_000) return justNow;

  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, ms] of UNITS) {
    if (abs >= ms) return formatter.format(Math.round(diff / ms), unit);
  }
  return formatter.format(Math.round(diff / 60_000), "minute");
}

/**
 * Relative time is written out on the server as well as in the browser. "5 minutes ago" is
 * the one form of a date that does not depend on where the reader is — an absolute date
 * does, and it is kept for the tooltip, where being an hour out costs nothing.
 *
 * Rendering it on the server matters because a list carries thirty of these: were the first
 * value an absolute date replaced after hydration, every row would change width at once and
 * the page would shift under the reader. What is served is what stays.
 *
 * This holds only while the pages are rendered per request, which every page of the forum
 * is — it reads the viewer's cookie. A page given a `revalidate` would freeze the phrase at
 * the moment it was cached, and would have to take an absolute date instead.
 */
export function TimeAgo({ date, className }: { date: Date | string; className?: string }) {
  const locale = useLocale();
  const t = useTranslations("common");
  const justNow = t("justNow");
  const value = typeof date === "string" ? new Date(date) : date;
  const absolute = value.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const [label, setLabel] = useState(() => relative(value, locale, justNow));

  useEffect(() => {
    const update = () => setLabel(relative(value, locale, justNow));
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, [value, locale, justNow]);

  return (
    // The tooltip still differs between server and browser — the server does not know the
    // reader's time zone — and the phrase itself may land on either side of a minute if the
    // page spent one in flight. Neither is a mistake worth a console warning.
    <time
      dateTime={value.toISOString()}
      title={absolute}
      className={className}
      suppressHydrationWarning
    >
      {label}
    </time>
  );
}
