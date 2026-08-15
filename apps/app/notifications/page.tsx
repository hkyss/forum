import { Bell } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { markAllReadAction } from "@/app/actions/notifications";
import { PageHeading } from "@/components/forum/page-heading";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { linkFor, listNotifications } from "@/lib/notifications/queries";
import { getViewer } from "@/lib/permissions";
import { cn, truncate } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("notifications"), robots: { index: false } };
}

export default async function NotificationsPage() {
  const [viewer, t, nav] = await Promise.all([
    getViewer(),
    getTranslations("notifications"),
    getTranslations("nav")
  ]);
  if (!viewer.user) redirect("/sign-in?next=/notifications");

  const items = await listNotifications(viewer);

  return (
    <div className="space-y-6">
      <PageHeading
        title={nav("notifications")}
        action={
          items.some((item) => !item.readAt) ? (
            <form action={markAllReadAction}>
              <Button variant="outline" size="sm" type="submit">
                {t("markAllRead")}
              </Button>
            </form>
          ) : null
        }
      />

      {/* Clipping keeps the tint of an unread row inside the rounded corners of the card. */}
      <Card className="divide-y divide-border overflow-hidden">
        {items.length === 0 ? (
          <EmptyState
            icon={<Bell className="size-8" />}
            title={t("empty")}
            description={t("emptyHint")}
          />
        ) : (
          items.map((item) => (
            <Link
              key={item.id}
              href={linkFor(item)}
              className={cn(
                "flex items-start gap-3 px-4 py-3.5 hover:bg-muted/40",
                !item.readAt && "bg-accent/25"
              )}
            >
              <Avatar name={item.actor.name ?? "?"} src={item.actor.image} size="sm" />

              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  <span className="font-serif font-medium">
                    {item.actor.name ?? t("fromForum")}
                  </span>{" "}
                  <span className="text-muted-foreground">{t(`types.${item.type}`)}</span>
                </p>

                {item.data.topicTitle ? (
                  <p className="truncate font-serif text-sm text-muted-foreground">
                    {String(item.data.topicTitle)}
                  </p>
                ) : null}

                {item.data.excerpt ? (
                  <p className="mt-0.5 font-serif text-xs text-muted-foreground">
                    {truncate(String(item.data.excerpt), 140)}
                  </p>
                ) : null}

                <p className="mt-1 text-xs text-muted-foreground">
                  <TimeAgo date={item.createdAt} />
                </p>
              </div>

              {!item.readAt ? (
                <span
                  className="mt-2 size-2 shrink-0 rounded-full bg-primary"
                  aria-label={t("unreadMark")}
                />
              ) : null}
            </Link>
          ))
        )}
      </Card>
    </div>
  );
}
