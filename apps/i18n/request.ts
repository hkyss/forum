import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";

export const LOCALES = ["ru", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = "forum-locale";

export function isLocale(value: string | undefined): value is Locale {
  return LOCALES.includes(value as Locale);
}

/**
 * Язык выбирается участником в профиле, а не префиксом в адресе: у темы должен
 * быть один канонический URL для поисковых систем. Порядок источников —
 * профиль (кладётся в куку при входе), кука, заголовок браузера, умолчание.
 */
export default getRequestConfig(async () => {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(cookieLocale)) {
    return { locale: cookieLocale, messages: await load(cookieLocale) };
  }

  const accepted = (await headers()).get("accept-language") ?? "";
  const preferred = accepted.split(",")[0]?.split("-")[0]?.trim();
  const locale: Locale = isLocale(preferred) ? preferred : "ru";

  return { locale, messages: await load(locale) };
});

async function load(locale: Locale) {
  return (await import(`../messages/${locale}.json`)).default;
}
