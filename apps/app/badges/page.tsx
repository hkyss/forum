import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Count } from "@/components/forum/count";
import { PageHeading } from "@/components/forum/page-heading";
import { Badge, EmptyState } from "@/components/ui/card";
import { isMetric, listBadges } from "@/lib/badges";
import { requireForumAccess } from "@/lib/permissions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("badges");
  return { title: t("title") };
}

export default async function BadgesPage() {
  const [viewer, t] = await Promise.all([requireForumAccess(), getTranslations("badges")]);
  const badges = await listBadges(viewer);

  const mine = badges.filter((item) => item.owned).length;

  function ruleText(rule: { metric: string; threshold: number } | null): string | null {
    if (!rule || !isMetric(rule.metric)) return null;
    return `${t(`metrics.${rule.metric}`)}: ${rule.threshold}`;
  }

  return (
    <div className="space-y-6">
      <PageHeading
        title={t("title")}
        action={
          viewer.user ? (
            <p className="text-sm text-muted-foreground">
              {t("yoursOf", { mine, total: badges.length })}
            </p>
          ) : null
        }
      />

      {badges.length === 0 ? (
        <EmptyState title={t("empty")} description={t("emptyHint")} />
      ) : (
        <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          {badges.map((item) => (
            <article key={item.slug}>
              <div className="flex items-baseline justify-between gap-2">
                <Link
                  href={`/badges/${item.slug}`}
                  className="font-serif font-semibold underline-offset-4 hover:underline"
                  style={item.color ? { color: item.color } : undefined}
                >
                  {item.name}
                </Link>

                {item.owned ? (
                  <Badge tone="success">
                    <Check className="size-3" /> {t("owned")}
                  </Badge>
                ) : null}
              </div>

              <p className="mt-1 font-serif text-sm leading-relaxed text-muted-foreground">
                {item.description}
              </p>

              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge tone="outline">{ruleText(item.rule) ?? t("manual")}</Badge>
                <span>
                  <Count kind="awardedTo" count={item.awardedCount} />
                </span>
              </p>
            </article>
          ))}
        </div>
      )}

      <p className="max-w-measure border-t border-border pt-4 text-xs text-muted-foreground">
        {t("howAutomaticWork")}
      </p>
    </div>
  );
}
