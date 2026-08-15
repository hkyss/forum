import { useTranslations } from "next-intl";

export type CountKind =
  | "topics"
  | "posts"
  | "replies"
  | "members"
  | "votes"
  | "views"
  | "bookmarks"
  | "awardedTo"
  | "unread"
  | "newPosts";

/**
 * A count and its noun. The catalogue owns the plural rules — English has two forms and
 * Russian four, and hand-rolling that in code is how a localised interface starts lying.
 *
 * The figure is wrapped in `<n>` inside the message so it can be set in the monospace with
 * tabular figures while the noun stays in the grotesque: counts down a list then form a
 * column instead of drifting.
 */
export function Count({ kind, count }: { kind: CountKind; count: number }) {
  const t = useTranslations("counts");

  return t.rich(kind, {
    count,
    n: (chunks) => <span className="tnum">{chunks}</span>
  });
}
