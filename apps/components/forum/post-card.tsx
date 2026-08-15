import { CheckCircle2, Link2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Alert, Badge } from "@/components/ui/card";
import type { PostView } from "@/lib/forum/queries";
import { cn } from "@/lib/utils";

/**
 * One post. Everything the author wrote is set in the serif — the body through `.prose-post`
 * and their name beside it. The frame around them (role, timestamp, position, notices) is the
 * engine speaking and stays in the grotesque.
 *
 * The page is one conversation, not a stack of equal blocks, so the post that opened it is
 * set apart: a larger avatar, a larger measure, and a rule under it. Everything below hangs
 * off a hairline running down the avatar column — the replies read as one chain, and the
 * chain ends where the last reply is. The avatars carry that line, so they stay visible on
 * a phone as well, where the wall of text was worst.
 *
 * A solution is marked with a rule down the left edge rather than a filled panel: it has to
 * read as "this one" without repainting a block of someone's writing.
 */
export function PostCard({
  post,
  topicSlug,
  isSolution,
  isOpener,
  isTopicAuthor,
  isLast,
  actions
}: {
  post: PostView;
  topicSlug: string;
  isSolution?: boolean;
  /** The post the topic started with — the first one, and only on the first page. */
  isOpener?: boolean;
  /** A reply written by the member who started the topic. */
  isTopicAuthor?: boolean;
  /** The last post on this page: the thread line stops at its avatar. */
  isLast?: boolean;
  actions?: React.ReactNode;
}) {
  const t = useTranslations("forum");
  const common = useTranslations("common");
  const roles = useTranslations("roles");
  const anchor = `post-${post.position}`;

  // The line runs the full height of a reply, so neighbouring replies join into one
  // unbroken rule. Under the last avatar there is nothing left to connect to.
  const threadLine = isOpener ? null : (
    <span
      aria-hidden
      className={cn(
        "absolute top-0 left-1/2 w-px -translate-x-1/2 bg-border",
        isLast ? "h-9" : "bottom-0"
      )}
    />
  );

  if (post.state === "deleted") {
    return (
      <div id={anchor} className="flex gap-3 sm:gap-4">
        <div className="relative flex w-10 shrink-0 justify-center">{threadLine}</div>
        <p className="min-w-0 flex-1 py-5 text-sm text-muted-foreground">{t("deletedPost")}</p>
      </div>
    );
  }

  return (
    <article
      id={anchor}
      className={cn(
        "scroll-mt-20",
        isOpener ? "border-b border-border pb-7" : "py-5",
        isSolution && "border-l-2 border-success pl-4 sm:-ml-4",
        post.state === "hidden" && "opacity-70"
      )}
    >
      <div className="flex gap-3 sm:gap-4">
        <div className="relative flex w-10 shrink-0 justify-center">
          {threadLine}
          <Avatar
            name={post.author.name ?? "?"}
            src={post.author.image}
            size={isOpener ? "md" : "sm"}
            className="relative mt-0.5"
          />
        </div>

        <div className="min-w-0 flex-1">
          <header className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-sm">
            {post.author.username ? (
              <Link
                href={`/u/${post.author.username}`}
                className={cn(
                  "font-serif font-semibold underline-offset-4 hover:underline",
                  isOpener && "text-base"
                )}
              >
                {post.author.name}
              </Link>
            ) : (
              <span className="font-serif font-semibold text-muted-foreground">
                {common("deletedMember")}
              </span>
            )}

            {isTopicAuthor && !isOpener ? <Badge tone="outline">{t("topicAuthor")}</Badge> : null}

            {post.author.role === "admin" || post.author.role === "moderator" ? (
              <Badge tone="outline">{roles(post.author.role)}</Badge>
            ) : null}

            {isSolution ? (
              <Badge tone="success">
                <CheckCircle2 className="size-3" /> {t("solution")}
              </Badge>
            ) : null}

            {/* The permalink is an icon of fixed width, so the timestamps in front of it end at
                the same place in every post and read as a column down the thread. */}
            <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
              <TimeAgo date={post.createdAt} />
              <Link
                href={`/t/${topicSlug}#${anchor}`}
                className="inline-flex hover:text-foreground"
                aria-label={t("permalink", { position: post.position })}
                title={t("permalink", { position: post.position })}
              >
                <Link2 className="size-3.5" />
              </Link>
            </span>
          </header>

          {post.state === "hidden" ? (
            <Alert tone="warning" className="mt-3">
              {t("hiddenPost")}
            </Alert>
          ) : null}

          {post.moderationState === "pending" ? (
            <Alert tone="warning" className="mt-3">
              {t("pendingReviewLong")}
            </Alert>
          ) : null}

          <div
            className={cn("prose-post mt-3", isOpener && "prose-post-lead")}
            // The HTML was sanitised on the server in lib/markdown — this is the only place
            // it is put into markup.
            dangerouslySetInnerHTML={{ __html: post.bodyHtml }}
          />

          {post.editedAt ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {t("edited")} <TimeAgo date={post.editedAt} />
              {post.editCount > 1 ? ` · ${t("editCount", { count: post.editCount })}` : ""}
            </p>
          ) : null}

          {post.author.signature ? (
            <p className="mt-4 border-t border-border pt-3 font-serif text-xs text-muted-foreground italic">
              {post.author.signature}
            </p>
          ) : null}

          {actions ? <div className="mt-4 flex flex-wrap items-center gap-1">{actions}</div> : null}
        </div>
      </div>
    </article>
  );
}
