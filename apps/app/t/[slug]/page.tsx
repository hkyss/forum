import { Flag, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/forum/pagination";
import { PostActions } from "@/components/forum/post-actions";
import { TopicTools } from "@/components/moderation/topic-tools";
import { PollCard } from "@/components/forum/poll-card";
import { PostCard } from "@/components/forum/post-card";
import { SubscribeButton } from "@/components/forum/subscribe-button";
import { Alert, Badge, Card } from "@/components/ui/card";
import { isSubscribed, myBookmarks, myReactions, reactionSummary } from "@/lib/forum/interactions";
import { getPoll } from "@/lib/forum/polls";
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

  const topic = await getTopicBySlug(viewer, slug);

  if (!topic) {
    // Тема могла быть влита в другую: её адрес обязан приводить туда, где
    // разговор продолжился, а не в «страница не найдена».
    const destination = await mergedDestination(slug);
    if (destination) redirect(`/t/${destination}`);
    notFound();
  }

  const page = Math.max(1, Number(pageParam ?? 1) || 1);
  const posts = await listPosts(viewer, topic.id, page);

  const postIds = posts.items.map((item) => item.id);
  const [reactions, mine, bookmarked, subscribed, poll] = await Promise.all([
    reactionSummary(postIds),
    myReactions(viewer, postIds),
    myBookmarks(viewer, postIds),
    isSubscribed(viewer, topic.id),
    getPoll(viewer, topic.id)
  ]);

  const maySolve = canMarkSolution(
    viewer,
    { authorId: topic.authorId, categoryId: topic.categoryId },
    topic.category.mode
  );

  // Счётчик просмотров и отметка прочитанного — побочные эффекты чтения,
  // поэтому они не влияют на то, что отрисуется.
  await registerTopicView(viewer, topic.id, posts.items.at(-1)?.position ?? 0);

  const mayReply = canReply(viewer, topic.category, topic);
  const blockedReason = silenceReason(viewer);

  return (
    <div className="space-y-4">
      <header>
        <nav className="text-sm text-muted-foreground">
          <Link href="/" className="hover:text-foreground">
            Главная
          </Link>
          <span aria-hidden> / </span>
          <Link href={`/c/${topic.category.slug}`} className="hover:text-foreground">
            {topic.category.name}
          </Link>
        </nav>

        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            {topic.isLocked ? <Lock className="size-4 text-muted-foreground" /> : null}
            {topic.title}
          </h1>

          {viewer.user ? (
            <div className="flex items-center gap-1">
              <SubscribeButton topicId={topic.id} topicSlug={topic.slug} subscribed={subscribed} />
              <Button asChild variant="ghost" size="icon" title="Пожаловаться на тему">
                <Link
                  href={`/report?target=topic&id=${topic.id}`}
                  aria-label="Пожаловаться на тему"
                >
                  <Flag />
                </Link>
              </Button>
            </div>
          ) : null}
        </div>

        {topic.tags.length ? (
          <div className="mt-2 flex flex-wrap gap-1">
            {topic.tags.map((tag) => (
              <Link key={tag.slug} href={`/tags/${tag.slug}`}>
                <Badge tone="outline">{tag.name}</Badge>
              </Link>
            ))}
          </div>
        ) : null}
      </header>

      {poll && page === 1 ? <PollCard poll={poll} topicSlug={topic.slug} /> : null}

      <div className="space-y-3">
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
        <Alert tone="neutral">Тема закрыта — новые ответы в неё не добавляются.</Alert>
      ) : mayReply ? (
        <ReplyBox topicId={topic.id} topicSlug={topic.slug} />
      ) : blockedReason ? (
        <Card className="p-4 text-sm text-muted-foreground">{blockedReason}</Card>
      ) : (
        <Card className="p-4 text-sm text-muted-foreground">
          В этой категории вам нельзя отвечать.
        </Card>
      )}

      {isModeratorOf(viewer, topic.categoryId) ? (
        <TopicTools
          topicId={topic.id}
          posts={posts.items.map((item) => ({
            id: item.id,
            position: item.position,
            excerpt: toPlainText(item.bodyMarkdown)
          }))}
        />
      ) : null}

      {posts.total > POSTS_PER_PAGE ? (
        <p className="text-center text-xs text-muted-foreground">Сообщений в теме: {posts.total}</p>
      ) : null}
    </div>
  );
}
