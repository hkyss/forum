import { Flag, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Breadcrumbs } from "@/components/forum/breadcrumbs";
import { Count } from "@/components/forum/count";
import { Pagination } from "@/components/forum/pagination";
import { PostActions } from "@/components/forum/post-actions";
import { PostVisibility } from "@/components/moderation/post-visibility";
import { TopicTools } from "@/components/moderation/topic-tools";
import { PollCard } from "@/components/forum/poll-card";
import { PostCard } from "@/components/forum/post-card";
import { SimilarTopics } from "@/components/forum/similar-topics";
import { SubscribeButton } from "@/components/forum/subscribe-button";
import { Alert, Badge } from "@/components/ui/card";
import { isSubscribed, myBookmarks, myReactions, reactionSummary } from "@/lib/forum/interactions";
import { getPoll } from "@/lib/forum/polls";
import { similarTopics } from "@/lib/embeddings/queries";
import {
  type CategorySummary,
  getTopicBySlug,
  listCategories,
  listPosts,
  POSTS_PER_PAGE,
  replyParents
} from "@/lib/forum/queries";
import { hashedSlugFor } from "@/lib/forum/slug";
import { toPlainText } from "@/lib/markdown";
import { mergedDestination } from "@/lib/moderation/topics";
import {
  canMarkSolution,
  canReply,
  getViewer,
  isModeratorOf,
  requireForumAccess,
  silenceReason,
  type Viewer
} from "@/lib/permissions";
import { registerTopicView } from "@/lib/forum/reading";
import { ReplyBox } from "@/components/forum/reply-box";
import { ReplyComposer } from "@/components/forum/reply-composer";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
};

/**
 * Where this moderator may take the topic: their own categories, minus the one it is already
 * in. The tree is flattened into "Parent / Child" names, since a select has no depth of its own.
 */
function moveTargets(categories: CategorySummary[], viewer: Viewer, currentId: string) {
  const targets: { slug: string; name: string }[] = [];

  const walk = (items: CategorySummary[], prefix: string) => {
    for (const item of items) {
      const name = prefix ? `${prefix} / ${item.name}` : item.name;
      if (item.id !== currentId && !item.isArchived && isModeratorOf(viewer, item.id)) {
        targets.push({ slug: item.slug, name });
      }
      walk(item.children, name);
    }
  };

  walk(categories, "");
  return targets;
}

/**
 * What else the forum has on this subject. It hangs below the end of the conversation and it
 * is found by comparing embeddings, which is the slowest question this page asks — so it is
 * asked behind a boundary of its own, after the posts have already been sent.
 *
 * It falls back to nothing rather than to an outline: the section disappears entirely when
 * there is no neighbouring topic, and a skeleton that resolves into an absence has promised
 * the reader something the page never had.
 */
async function SimilarSection({ viewer, topicId }: { viewer: Viewer; topicId: string }) {
  return <SimilarTopics topics={await similarTopics(viewer, topicId)} />;
}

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
  const viewer = await requireForumAccess();
  const [t, serverErrors] = await Promise.all([
    getTranslations("forum"),
    getTranslations("serverErrors")
  ]);

  const topic = await getTopicBySlug(viewer, slug);

  if (!topic) {
    // The topic may have been merged away: its address has to lead to where the conversation
    // continued, not to "page not found".
    const destination = await mergedDestination(slug);
    if (destination) redirect(`/t/${destination}`);

    // Or the link may predate the hash in topic addresses, and lead to the same conversation
    // at the address it has now.
    const hashed = await hashedSlugFor(slug);
    if (hashed) redirect(`/t/${hashed}`);

    notFound();
  }

  const page = Math.max(1, Number(pageParam ?? 1) || 1);
  const posts = await listPosts(viewer, topic.id, page);

  const postIds = posts.items.map((item) => item.id);
  const onLastPage = page >= posts.pageCount;

  const [reactions, mine, bookmarked, subscribed, poll, parents] = await Promise.all([
    reactionSummary(postIds),
    myReactions(viewer, postIds),
    myBookmarks(viewer, postIds),
    isSubscribed(viewer, topic.id),
    getPoll(viewer, topic.id),
    replyParents(posts.items.map((item) => item.replyToPostId).filter((id) => id !== null))
  ]);

  const maySolve = canMarkSolution(
    viewer,
    { authorId: topic.authorId, categoryId: topic.categoryId },
    topic.category.mode
  );

  // View counting and the read marker are side effects of reading, so they do not influence
  // what gets rendered — and are not waited for: the writes are queued and run once this
  // response has been sent.
  registerTopicView(viewer, topic.id, posts.items.at(-1)?.position ?? 0);

  const mayReply = canReply(viewer, topic.category, topic);
  const blockedReason = silenceReason(viewer);
  const mayModerate = isModeratorOf(viewer, topic.categoryId);
  const destinations = mayModerate
    ? moveTargets(await listCategories(viewer), viewer, topic.categoryId)
    : [];

  return (
    // The quote button lives under a post and the field it fills is at the foot of the page,
    // so what is being written has to be held above both of them.
    <ReplyComposer>
      <div className="space-y-6">
        <header className="border-b border-border pb-5">
          <Breadcrumbs
            trail={[
              ...(topic.category.parent
                ? [
                    {
                      label: topic.category.parent.name,
                      href: `/c/${topic.category.parent.slug}`
                    }
                  ]
                : []),
              { label: topic.category.name, href: `/c/${topic.category.slug}` }
            ]}
          />

          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <h1 className="flex flex-wrap items-center gap-2 font-serif text-2xl leading-tight font-semibold tracking-tight">
              {topic.isLocked ? <Lock className="size-4 text-muted-foreground" /> : null}
              {topic.title}
            </h1>

            {viewer.user ? (
              <div className="flex shrink-0 items-center gap-1">
                <SubscribeButton
                  topicId={topic.id}
                  topicSlug={topic.slug}
                  subscribed={subscribed}
                />
                <Button asChild variant="ghost" size="icon" title={t("reportTopic")}>
                  <Link href={`/report?target=topic&id=${topic.id}`} aria-label={t("reportTopic")}>
                    <Flag />
                  </Link>
                </Button>

                {/* Beside the other actions on the topic as a whole, and on every page of it. */}
                {mayModerate ? (
                  <TopicTools
                    topicId={topic.id}
                    isPinned={topic.isPinned}
                    isLocked={topic.isLocked}
                    duplicateOf={topic.duplicateOf}
                    categories={destinations}
                    posts={posts.items.map((item) => ({
                      id: item.id,
                      position: item.position,
                      excerpt: toPlainText(item.bodyMarkdown)
                    }))}
                  />
                ) : null}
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

        {/* No dividers: the opening post carries a rule of its own and the replies below are
          held together by the line running down the avatar column. */}
        <div>
          {posts.items.map((post, index) => (
            <PostCard
              key={post.id}
              post={post}
              topicSlug={topic.slug}
              isSolution={post.id === topic.solutionPostId}
              isOpener={post.position === 1}
              isTopicAuthor={post.author.id === topic.authorId}
              isLast={index === posts.items.length - 1}
              replyTo={post.replyToPostId ? parents.get(post.replyToPostId) : undefined}
              actions={
                post.state === "visible" ? (
                  <>
                    <PostActions
                      postId={post.id}
                      topicSlug={topic.slug}
                      counts={reactions.get(post.id) ?? []}
                      mine={[...(mine.get(post.id) ?? [])]}
                      bookmarked={bookmarked.has(post.id)}
                      canReply={mayReply}
                      canMarkSolution={maySolve && post.position > 1}
                      isSolution={post.id === topic.solutionPostId}
                      signedIn={Boolean(viewer.user)}
                    />
                    {mayModerate ? <PostVisibility postId={post.id} hidden={false} /> : null}
                  </>
                ) : post.state === "hidden" && mayModerate ? (
                  // A hidden post is only shown to moderators, and the only thing left to do
                  // with it is to put it back.
                  <PostVisibility postId={post.id} hidden />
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
        ) : !viewer.user ? (
          // The one thing this page wants from a stranger is that they sign in, so the sentence
          // that says so is the link that does it, and it brings them back to this topic.
          <p className="border-t border-border pt-4 text-sm text-muted-foreground">
            <Link
              href={`/sign-in?next=/t/${topic.slug}`}
              className="text-foreground underline underline-offset-4"
            >
              {serverErrors("signInToWrite")}
            </Link>
          </p>
        ) : blockedReason ? (
          <p className="border-t border-border pt-4 text-sm text-muted-foreground">
            {serverErrors(blockedReason.key, blockedReason.params)}
          </p>
        ) : (
          <p className="border-t border-border pt-4 text-sm text-muted-foreground">
            {t("cannotReplyHere")}
          </p>
        )}

        {posts.total > POSTS_PER_PAGE ? (
          <p className="text-center text-xs text-muted-foreground">
            <Count kind="posts" count={posts.total} />
          </p>
        ) : null}

        {/* Only where a reader actually runs out of conversation. On page three of five the
            offer to leave for another topic is an interruption, not a suggestion. */}
        {onLastPage ? (
          <Suspense fallback={null}>
            <SimilarSection viewer={viewer} topicId={topic.id} />
          </Suspense>
        ) : null}
      </div>
    </ReplyComposer>
  );
}
