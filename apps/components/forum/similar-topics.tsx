import Link from "next/link";
import { useTranslations } from "next-intl";
import { SectionHeading } from "@/components/forum/section-heading";
import { TimeAgo } from "@/components/forum/time-ago";
import type { SimilarTopic } from "@/lib/embeddings/queries";

/**
 * What else the forum has on this subject, under the end of a conversation.
 *
 * Deliberately quieter than a topic list: no avatars, no status markers, no unread counts.
 * A reader who has just finished a topic is being offered a next one, not a second feed to
 * work through — and the distance that put these rows here is not shown, because a number
 * nobody can act on is decoration.
 */
export function SimilarTopics({ topics }: { topics: SimilarTopic[] }) {
  const t = useTranslations("forum");

  if (topics.length === 0) return null;

  return (
    <section className="pt-2">
      <SectionHeading title={t("similarTopics")} />

      <ul className="divide-y divide-border">
        {topics.map((topic) => (
          <li key={topic.id} className="py-3">
            {/* Only the title opens the topic, so only the title answers to the cursor —
                the same rule the topic rows follow. */}
            <Link
              href={`/t/${topic.slug}`}
              className="font-serif text-[0.9375rem] leading-snug font-medium underline-offset-4 hover:underline"
            >
              {topic.title}
            </Link>

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <Link
                href={`/c/${topic.categorySlug}`}
                className="underline-offset-4 hover:text-foreground hover:underline"
              >
                <span
                  className="mr-1.5 inline-block size-2 rounded-full align-middle"
                  style={{ backgroundColor: topic.categoryColor ?? "var(--muted-foreground)" }}
                />
                {topic.categoryName}
              </Link>

              <span aria-hidden>·</span>
              <TimeAgo date={topic.lastPostAt} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
