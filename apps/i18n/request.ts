import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";

export const LOCALES = ["en", "ru"] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = "forum-locale";

export function isLocale(value: string | undefined): value is Locale {
  return LOCALES.includes(value as Locale);
}

/**
 * A member picks their language in their profile, not through a URL prefix: a topic must
 * have one canonical address for search engines. Sources in order — profile (written to a
 * cookie at sign-in), cookie, browser header, default.
 */
export default getRequestConfig(async () => {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(cookieLocale)) {
    return { locale: cookieLocale, messages: await load(cookieLocale) };
  }

  const accepted = (await headers()).get("accept-language") ?? "";
  const preferred = accepted.split(",")[0]?.split("-")[0]?.trim();
  const locale: Locale = isLocale(preferred) ? preferred : "en";

  return { locale, messages: await load(locale) };
});

async function load(locale: Locale) {
  return (await import(`../messages/${locale}.json`)).default;
}
