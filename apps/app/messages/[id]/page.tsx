import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { TimeAgo } from "@/components/forum/time-ago";
import { LeaveConversation } from "@/components/messages/leave-conversation";
import { MessageComposer } from "@/components/messages/message-composer";
import { Avatar } from "@/components/ui/avatar";
import { Alert, Card } from "@/components/ui/card";
import { getConversation } from "@/lib/messaging/queries";
import { markConversationRead } from "@/lib/messaging/write";
import { getViewer } from "@/lib/permissions";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const viewer = await getViewer();
  const thread = await getConversation(viewer, id);

  // The subject of a conversation must not leak into a tab title for outsiders.
  const t = await getTranslations("nav");
  return { title: thread ? thread.subject : t("messages"), robots: { index: false } };
}

export default async function ConversationPage({ params }: Props) {
  const [t, common] = await Promise.all([getTranslations("messages"), getTranslations("common")]);
  const { id } = await params;
  const viewer = await getViewer();
  if (!viewer.user) redirect(`/sign-in?next=/messages/${id}`);

  const thread = await getConversation(viewer, id);
  if (!thread) notFound();

  // Opening it counts as reading it.
  await markConversationRead(viewer, id);

  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <Link
          href="/messages"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" /> {t("allConversations")}
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">{thread.subject}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {thread.participants.map((person) => (
                <Link
                  key={person.id}
                  href={`/u/${person.username}`}
                  className="hover:text-foreground"
                >
                  {person.name}
                </Link>
              ))}
            </p>
          </div>

          <LeaveConversation conversationId={thread.id} disabled={!thread.canWrite} />
        </div>
      </header>

      <div className="space-y-3">
        {thread.messages.map((message) => {
          const own = message.author.id === viewer.user?.id;

          return (
            <Card key={message.id} className={own ? "border-primary/30 bg-accent/20 p-4" : "p-4"}>
              <div className="flex gap-3">
                <Avatar
                  name={message.author.name ?? "?"}
                  src={message.author.image}
                  size="sm"
                  className="hidden sm:flex"
                />

                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    {message.author.username ? (
                      <Link
                        href={`/u/${message.author.username}`}
                        className="font-medium hover:text-primary"
                      >
                        {message.author.name}
                      </Link>
                    ) : (
                      <span className="font-medium text-muted-foreground">
                        {common("deletedMember")}
                      </span>
                    )}
                    <span className="ml-auto text-xs text-muted-foreground">
                      <TimeAgo date={message.createdAt} />
                    </span>
                  </p>

                  {message.state === "deleted" ? (
                    <p className="mt-2 text-sm text-muted-foreground">{t("messageDeleted")}</p>
                  ) : (
                    <div
                      className="prose-post mt-2 text-[15px]"
                      // The HTML was sanitised by the same pipeline as posts.
                      dangerouslySetInnerHTML={{ __html: message.bodyHtml }}
                    />
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {thread.canWrite ? (
        <MessageComposer conversationId={thread.id} />
      ) : (
        <Alert tone="neutral">{t("youLeft")}</Alert>
      )}
    </div>
  );
}
