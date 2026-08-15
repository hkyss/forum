import { Flag, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Count } from "@/components/forum/count";
import { Pagination } from "@/components/forum/pagination";
import { PostActions } from "@/components/forum/post-actions";
import { TopicTools } from "@/components/moderation/topic-tools";
import { PollCard } from "@/components/forum/poll-card";
import { PostCard } from "@/components/forum/post-card";
import { SimilarTopics } from "@/components/forum/similar-topics";
import { SubscribeButton } from "@/components/forum/subscribe-button";
import { Alert, Badge } from "@/components/ui/card";
import { isSubscribed, myBookmarks, myReactions, reactionSummary } from "@/lib/forum/interactions";
import { getPoll } from "@/lib/forum/polls";
import { similarTopics } from "@/lib/embeddings/queries";
import { getTopicBySlug, listPosts, POSTS_PER_PAGE } from "@/lib/forum/queries";
import { toPlainText } from "@/lib/markdown";
import { mergedDestination } from "@/lib/moderation/topics";
import {
  canMarkSolution,
  canReply,
  getViewer,
  isModeratorOf,
  silenceReason
} from "@/lib/permissions";
import { registerTopicView } from "@/lib/forum/reading";
import { ReplyBox } from "@/components/forum/reply-box";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const viewer = await getViewer();
  const topic = await getTopicBySlug(viewer, slug);
  if (!topic) return {};

  const first = await listPosts(viewer, topic.id, 1, 1);
  const description = first.items[0] ? toPlainText(first.items[0].bodyMarkdown).slice(0, 200) : "";

  return {
    title: topic.title,
    description,
    alternates: { canonical: `/t/${topic.slug}` },
    openGraph: { title: topic.title, description, type: "article" }
  };
}

export default async function TopicPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { page: pageParam } = await searchParams;
  const viewer = await getViewer();
  const [t, nav, serverErrors] = await Promise.all([
    getTranslations("forum"),
    getTranslations("nav"),
    getTranslations("serverErrors")
  ]);

  const topic = await getTopicBySlug(viewer, slug);

  if (!topic) {
    // The topic may have been merged away: its address has to lead to where the conversation
    // continued, not to "page not found".
    const destination = await mergedDestination(slug);
    if (destination) redirect(`/t/${destination}`);
    notFound();
  }

  const page = Math.max(1, Number(pageParam ?? 1) || 1);
  const posts = await listPosts(viewer, topic.id, page);

  const postIds = posts.items.map((item) => item.id);
  const onLastPage = page >= posts.pageCount;

  const [reactions, mine, bookmarked, subscribed, poll, similar] = await Promise.all([
    reactionSummary(postIds),
    myReactions(viewer, postIds),
    myBookmarks(viewer, postIds),
    isSubscribed(viewer, topic.id),
    getPoll(viewer, topic.id),
    // Only where a reader actually runs out of conversation. On page three of five the offer
    // to leave for another topic is an interruption, not a suggestion.
    onLastPage ? similarTopics(viewer, topic.id) : Promise.resolve([])
  ]);

  const maySolve = canMarkSolution(
    viewer,
    { authorId: topic.authorId, categoryId: topic.categoryId },
    topic.category.mode
  );

  // View counting and the read marker are side effects of reading, so they do not influence
  // what gets rendered.
  await registerTopicView(viewer, topic.id, posts.items.at(-1)?.position ?? 0);

  const mayReply = canReply(viewer, topic.category, topic);
  const blockedReason = silenceReason(viewer);

  return (
    <div className="space-y-6">
      <header className="border-b border-border pb-5">
        <nav className="text-xs text-muted-foreground">
          <Link href="/" className="underline-offset-4 hover:text-foreground hover:underline">
            {nav("home")}
          </Link>
          <span aria-hidden> / </span>
          <Link
            href={`/c/${topic.category.slug}`}
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            {topic.category.name}
          </Link>
        </nav>

        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <h1 className="flex flex-wrap items-center gap-2 font-serif text-2xl leading-tight font-semibold tracking-tight">
            {topic.isLocked ? <Lock className="size-4 text-muted-foreground" /> : null}
            {topic.title}
          </h1>

          {viewer.user ? (
            <div className="flex shrink-0 items-center gap-1">
              <SubscribeButton topicId={topic.id} topicSlug={topic.slug} subscribed={subscribed} />
              <Button asChild variant="ghost" size="icon" title={t("reportTopic")}>
                <Link href={`/report?target=topic&id=${topic.id}`} aria-label={t("reportTopic")}>
                  <Flag />
                </Link>
              </Button>
            </div>
          ) : null}
        </div>

        {topic.tags.length ? (
          <div className="mt-3 flex flex-wrap gap-1">
            {topic.tags.map((tag) => (
              <Link key={tag.slug} href={`/tags/${tag.slug}`}>
                <Badge tone="outline">{tag.name}</Badge>
              </Link>
            ))}
          </div>
        ) : null}
      </header>

      {topic.duplicateOf ? (
        <Alert tone="neutral">
          {t("duplicateOf")}{" "}
          <Link
            href={`/t/${topic.duplicateOf.slug}`}
            className="font-serif underline underline-offset-4"
          >
            {topic.duplicateOf.title}
          </Link>
        </Alert>
      ) : null}

      {poll && page === 1 ? <PollCard poll={poll} topicSlug={topic.slug} /> : null}

      <div className="divide-y divide-border">
        {posts.items.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            topicSlug={topic.slug}
            isSolution={post.id === topic.solutionPostId}
            actions={
              post.state === "visible" ? (
                <PostActions
                  postId={post.id}
                  topicSlug={topic.slug}
                  counts={reactions.get(post.id) ?? []}
                  mine={[...(mine.get(post.id) ?? [])]}
                  bookmarked={bookmarked.has(post.id)}
                  canReply={mayReply}
                  canMarkSolution={maySolve && post.position > 1}
                  isSolution={post.id === topic.solutionPostId}
                />
              ) : null
            }
          />
        ))}
      </div>

      <Pagination
        page={posts.page}
        pageCount={posts.pageCount}
        hrefFor={(value) => `/t/${topic.slug}?page=${value}`}
      />

      {topic.isLocked ? (
        <Alert tone="neutral">{t("lockedNotice")}</Alert>
      ) : mayReply ? (
        <ReplyBox topicId={topic.id} topicSlug={topic.slug} />
      ) : blockedReason ? (
        <p className="border-t border-border pt-4 text-sm text-muted-foreground">
          {serverErrors(blockedReason.key, blockedReason.params)}
        </p>
      ) : (
        <p className="border-t border-border pt-4 text-sm text-muted-foreground">
          {t("cannotReplyHere")}
        </p>
      )}

      {isModeratorOf(viewer, topic.categoryId) ? (
        <TopicTools
          duplicateOf={topic.duplicateOf}
          topicId={topic.id}
          posts={posts.items.map((item) => ({
            id: item.id,
            position: item.position,
            excerpt: toPlainText(item.bodyMarkdown)
          }))}
        />
      ) : null}

      {posts.total > POSTS_PER_PAGE ? (
        <p className="text-center text-xs text-muted-foreground">
          <Count kind="posts" count={posts.total} />
        </p>
      ) : null}

      <SimilarTopics topics={similar} />
    </div>
  );
}
