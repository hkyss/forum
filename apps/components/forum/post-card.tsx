import { CheckCircle2, Link2 } from "lucide-react";
import Link from "next/link";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Alert, Badge, Card } from "@/components/ui/card";
import type { PostView } from "@/lib/forum/queries";
import { cn } from "@/lib/utils";

const ROLE_LABEL: Record<string, string> = {
  admin: "Админ",
  moderator: "Модератор"
};

export function PostCard({
  post,
  topicSlug,
  isSolution,
  actions
}: {
  post: PostView;
  topicSlug: string;
  isSolution?: boolean;
  actions?: React.ReactNode;
}) {
  const anchor = `post-${post.position}`;

  if (post.state === "deleted") {
    return (
      <Card id={anchor} className="p-4 text-sm text-muted-foreground">
        Сообщение удалено
      </Card>
    );
  }

  return (
    <Card
      id={anchor}
      className={cn(
        "scroll-mt-20 p-4",
        isSolution && "border-success/50 bg-success/5",
        post.state === "hidden" && "opacity-70"
      )}
    >
      <div className="flex gap-3">
        <div className="hidden sm:block">
          <Avatar name={post.author.name ?? "?"} src={post.author.image} size="md" />
        </div>

        <div className="min-w-0 flex-1">
          <header className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            {post.author.username ? (
              <Link href={`/u/${post.author.username}`} className="font-medium hover:text-primary">
                {post.author.name}
              </Link>
            ) : (
              <span className="font-medium text-muted-foreground">удалённый участник</span>
            )}

            {post.author.role && ROLE_LABEL[post.author.role] ? (
              <Badge tone="primary">{ROLE_LABEL[post.author.role]}</Badge>
            ) : null}

            {isSolution ? (
              <Badge tone="success">
                <CheckCircle2 className="size-3" /> Решение
              </Badge>
            ) : null}

            <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
              <TimeAgo date={post.createdAt} />
              <Link
                href={`/t/${topicSlug}#${anchor}`}
                className="hover:text-foreground"
                aria-label={`Ссылка на сообщение №${post.position}`}
              >
                <Link2 className="size-3.5" />
              </Link>
            </span>
          </header>

          {post.state === "hidden" ? (
            <Alert tone="warning" className="mt-2">
              Сообщение скрыто модератором
            </Alert>
          ) : null}

          {post.moderationState === "pending" ? (
            <Alert tone="warning" className="mt-2">
              Ожидает проверки модератора — пока его видите только вы и модераторы
            </Alert>
          ) : null}

          <div
            className="prose-post mt-2 text-[15px]"
            // HTML уже прошёл санитизацию на сервере в lib/markdown — это
            // единственное место, где он вставляется в разметку.
            dangerouslySetInnerHTML={{ __html: post.bodyHtml }}
          />

          {post.editedAt ? (
            <p className="mt-2 text-xs text-muted-foreground">
              изменено <TimeAgo date={post.editedAt} />
              {post.editCount > 1 ? ` · правок: ${post.editCount}` : ""}
            </p>
          ) : null}

          {post.author.signature ? (
            <p className="mt-3 border-t border-border pt-2 text-xs text-muted-foreground">
              {post.author.signature}
            </p>
          ) : null}

          {actions ? <div className="mt-3 flex flex-wrap items-center gap-1">{actions}</div> : null}
        </div>
      </div>
    </Card>
  );
}
