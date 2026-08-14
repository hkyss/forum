import { Mail, PenSquare } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { listConversations } from "@/lib/messaging/queries";
import { getViewer } from "@/lib/permissions";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Сообщения" };

export default async function MessagesPage() {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/sign-in?next=/messages");

  const conversations = await listConversations(viewer);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Сообщения</h1>
        <Button asChild size="sm">
          <Link href="/messages/new">
            <PenSquare /> Написать
          </Link>
        </Button>
      </div>

      <Card className="divide-y divide-border">
        {conversations.length === 0 ? (
          <EmptyState
            icon={<Mail className="size-8" />}
            title="Переписки пока нет"
            description="Личные сообщения видны только их участникам."
            action={
              <Button asChild size="sm">
                <Link href="/messages/new">Написать первому</Link>
              </Button>
            }
          />
        ) : (
          conversations.map((item) => (
            <Link
              key={item.id}
              href={`/messages/${item.id}`}
              className={cn(
                "flex items-start gap-3 px-4 py-3 hover:bg-muted/40",
                item.unread && "bg-accent/30"
              )}
            >
              <div className="flex -space-x-2">
                {item.participants.slice(0, 3).map((person) => (
                  <Avatar
                    key={person.username}
                    name={person.name}
                    src={person.image}
                    size="sm"
                    className="ring-2 ring-card"
                  />
                ))}
                {item.participants.length === 0 ? <Avatar name="?" size="sm" /> : null}
              </div>

              <div className="min-w-0 flex-1">
                <p className={cn("truncate text-sm", item.unread && "font-semibold")}>
                  {item.subject}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {item.participants.map((person) => person.name).join(", ") || "участник удалён"}
                </p>
              </div>

              <div className="shrink-0 text-right text-xs text-muted-foreground">
                <TimeAgo date={item.lastMessageAt} />
                <div>{item.messagesCount}</div>
              </div>
            </Link>
          ))
        )}
      </Card>
    </div>
  );
}
