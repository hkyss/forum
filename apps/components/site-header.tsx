import { Search, Shield } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MessagesLink } from "@/components/messages/messages-link";
import { MobileNav } from "@/components/mobile-nav";
import { NotificationBell } from "@/components/notification-bell";
import { Button } from "@/components/ui/button";
import { UserMenu } from "@/components/user-menu";
import { unreadConversations } from "@/lib/messaging/queries";
import { unreadCount } from "@/lib/notifications/queries";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

const NAV_LINK =
  "text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline";

/**
 * The header renders on the server: which items exist depends on the viewer's role, and a
 * guest must not receive the markup of moderator links even hidden.
 */
export async function SiteHeader() {
  const [viewer, settings, t] = await Promise.all([
    getViewer(),
    getSettings(),
    getTranslations("nav")
  ]);

  const canModerate = viewer.role === "moderator" || viewer.role === "admin";

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
        {/* The community named itself, so the wordmark is set in the serif. */}
        <Link
          href="/"
          className="font-serif text-lg leading-none font-semibold tracking-tight text-foreground"
        >
          {settings.forumName}
        </Link>

        <MobileNav />

        <nav className="hidden items-center gap-5 text-sm sm:flex">
          <Link href="/latest" className={NAV_LINK}>
            {t("latest")}
          </Link>
          <Link href="/tags" className={NAV_LINK}>
            {t("tags")}
          </Link>
          <Link href="/members" className={NAV_LINK}>
            {t("members")}
          </Link>
          <Link href="/badges" className={NAV_LINK}>
            {t("badges")}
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
                // The quota is enough to know: counting what is left on every page is
                // expensive, and the invites page itself explains when it has run out.
                canInvite={canModerate || settings.memberInviteQuota > 0}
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
