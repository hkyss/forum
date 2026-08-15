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
 * Relative time is computed in the browser only: on the server "5 minutes ago" would be
 * cached and freeze. Until hydration an absolute date is shown, so the page still makes
 * sense without JavaScript.
 */
export function TimeAgo({ date, className }: { date: Date | string; className?: string }) {
  const locale = useLocale();
  const t = useTranslations("common");
  const justNow = t("justNow");
  const value = typeof date === "string" ? new Date(date) : date;
  const absolute = value.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const [label, setLabel] = useState(absolute);

  useEffect(() => {
    const update = () => setLabel(relative(value, locale, justNow));
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, [value, locale, justNow]);

  return (
    // The content deliberately differs between server and browser: the server knows neither
    // the reader's time zone nor the moment they will open the page.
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
