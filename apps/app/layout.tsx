import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import Script from "next/script";
import { Toaster } from "sonner";
import { SiteHeader } from "@/components/site-header";
import { StaleAssetGuard } from "@/components/stale-assets";
import { THEME_BOOTSTRAP } from "@/components/theme-provider";
import { getSettings } from "@/lib/settings";
import "./styles.css";

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings();
  return {
    title: { default: settings.forumName, template: `%s — ${settings.forumName}` },
    description: settings.forumDescription,
    openGraph: {
      siteName: settings.forumName,
      type: "website"
    },
    robots: settings.membersOnly ? { index: false, follow: false } : undefined
  };
}

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const locale = await getLocale();
  const messages = await getMessages();
  const t = await getTranslations("footer");

  return (
    <html lang={locale} suppressHydrationWarning>
      <body className="min-h-dvh">
        {/* Sets the theme class before the first paint; outside the hydration tree. */}
        <Script id="theme-bootstrap" strategy="beforeInteractive">
          {THEME_BOOTSTRAP}
        </Script>

        {/* Outside the provider: it renders nothing and must survive a broken catalogue. */}
        <StaleAssetGuard />

        <NextIntlClientProvider locale={locale} messages={messages}>
          <div className="flex min-h-dvh flex-col">
            <SiteHeader />
            <main className="mx-auto w-full max-w-page flex-1 px-4 py-10">{children}</main>
            <footer className="border-t border-border py-8">
              <div className="mx-auto max-w-page px-4 text-sm text-muted-foreground">
                {t("poweredBy")}
              </div>
            </footer>
          </div>
          <Toaster position="bottom-right" closeButton richColors />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
