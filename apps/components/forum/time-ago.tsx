"use client";

import { useEffect, useState } from "react";
import { useLocale } from "next-intl";

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000_000],
  ["month", 2_592_000_000],
  ["week", 604_800_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000]
];

function relative(date: Date, locale: string): string {
  const diff = date.getTime() - Date.now();
  const abs = Math.abs(diff);

  if (abs < 45_000) return locale === "ru" ? "только что" : "just now";

  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, ms] of UNITS) {
    if (abs >= ms) return formatter.format(Math.round(diff / ms), unit);
  }
  return formatter.format(Math.round(diff / 60_000), "minute");
}

/**
 * Относительное время считается только в браузере: на сервере «5 минут назад»
 * закэшируется и застынет. До гидратации показывается абсолютная дата, поэтому
 * без JavaScript страница всё равно осмысленна.
 */
export function TimeAgo({ date, className }: { date: Date | string; className?: string }) {
  const locale = useLocale();
  const value = typeof date === "string" ? new Date(date) : date;
  const absolute = value.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const [label, setLabel] = useState(absolute);

  useEffect(() => {
    const update = () => setLabel(relative(value, locale));
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, [value, locale]);

  return (
    // Содержимое намеренно расходится между сервером и браузером: сервер не
    // знает ни часового пояса читателя, ни момента, когда тот откроет страницу.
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
