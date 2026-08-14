import { Bell } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { markAllReadAction } from "@/app/actions/notifications";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { linkFor, listNotifications, TYPE_LABEL } from "@/lib/notifications/queries";
import { getViewer } from "@/lib/permissions";
import { cn, truncate } from "@/lib/utils";

export const metadata: Metadata = { title: "Уведомления" };

export default async function NotificationsPage() {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/notifications");

  const items = await listNotifications(viewer);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Уведомления</h1>

        {items.some((item) => !item.readAt) ? (
          <form action={markAllReadAction}>
            <Button variant="outline" size="sm" type="submit">
              Отметить всё прочитанным
            </Button>
          </form>
        ) : null}
      </div>

      <Card className="divide-y divide-border">
        {items.length === 0 ? (
          <EmptyState
            icon={<Bell className="size-8" />}
            title="Уведомлений пока нет"
            description="Здесь появятся ответы на ваши сообщения, упоминания и реакции."
          />
        ) : (
          items.map((item) => (
            <Link
              key={item.id}
              href={linkFor(item)}
              className={cn(
                "flex items-start gap-3 px-4 py-3 hover:bg-muted/40",
                !item.readAt && "bg-accent/30"
              )}
            >
              <Avatar name={item.actor.name ?? "?"} src={item.actor.image} size="sm" />

              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  <span className="font-medium">{item.actor.name ?? "Форум"}</span>{" "}
                  <span className="text-muted-foreground">
                    {TYPE_LABEL[item.type] ?? item.type}
                  </span>
                </p>

                {item.data.topicTitle ? (
                  <p className="truncate text-sm text-muted-foreground">
                    {String(item.data.topicTitle)}
                  </p>
                ) : null}

                {item.data.excerpt ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">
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
                  aria-label="Не прочитано"
                />
              ) : null}
            </Link>
          ))
        )}
      </Card>
    </div>
  );
}
