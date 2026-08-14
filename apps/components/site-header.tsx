import { Search, Shield } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MessagesLink } from "@/components/messages/messages-link";
import { NotificationBell } from "@/components/notification-bell";
import { Button } from "@/components/ui/button";
import { UserMenu } from "@/components/user-menu";
import { unreadConversations } from "@/lib/messaging/queries";
import { unreadCount } from "@/lib/notifications/queries";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

/**
 * Шапка рендерится на сервере: состав пунктов зависит от роли, и отдавать
 * гостю разметку модераторских ссылок нельзя даже скрытой.
 */
export async function SiteHeader() {
  const [viewer, settings, t] = await Promise.all([
    getViewer(),
    getSettings(),
    getTranslations("nav")
  ]);

  const canModerate = viewer.role === "moderator" || viewer.role === "admin";

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
        <Link href="/" className="font-semibold tracking-tight">
          {settings.forumName}
        </Link>

        <nav className="hidden items-center gap-1 text-sm sm:flex">
          <Link
            href="/latest"
            className="rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {t("latest")}
          </Link>
          <Link
            href="/tags"
            className="rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {t("tags")}
          </Link>
          <Link
            href="/members"
            className="rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {t("members")}
          </Link>
          <Link
            href="/badges"
            className="rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Бейджи
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <Button asChild variant="ghost" size="icon" aria-label={t("search")}>
            <Link href="/search">
              <Search />
            </Link>
          </Button>

          {viewer.user ? (
            <>
              <MessagesLink unread={await unreadConversations(viewer)} label={t("messages")} />
              <NotificationBell initialUnread={await unreadCount(viewer)} />
              {canModerate ? (
                <Button asChild variant="ghost" size="icon" aria-label={t("moderation")}>
                  <Link href="/moderation">
                    <Shield />
                  </Link>
                </Button>
              ) : null}
              <UserMenu
                user={{
                  name: viewer.user.name,
                  username: viewer.user.username,
                  image: viewer.user.image,
                  role: viewer.role
                }}
              />
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/sign-in">{t("signIn")}</Link>
              </Button>
              {settings.registrationMode !== "closed" ? (
                <Button asChild size="sm">
                  <Link href="/sign-up">{t("signUp")}</Link>
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </header>
  );
}
