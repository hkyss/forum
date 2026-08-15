import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeading } from "@/components/forum/page-heading";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/card";
import { badgeHolders, isMetric, listBadges } from "@/lib/badges";
import { getViewer, requireForumAccess } from "@/lib/permissions";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const viewer = await getViewer();
  const item = (await listBadges(viewer)).find((badge) => badge.slug === slug);

  return item ? { title: item.name, description: item.description } : {};
}

export default async function BadgePage({ params }: Props) {
  const { slug } = await params;
  const [viewer, t] = await Promise.all([requireForumAccess(), getTranslations("badges")]);

  const item = (await listBadges(viewer)).find((badge) => badge.slug === slug);
  if (!item) notFound();

  const holders = await badgeHolders(slug);
  const rule = item.rule && isMetric(item.rule.metric) ? t(`metrics.${item.rule.metric}`) : null;

  return (
    <div className="space-y-6">
      <Link
        href="/badges"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ArrowLeft className="size-3.5" /> {t("allBadges")}
      </Link>

      <PageHeading
        title={<span style={item.color ? { color: item.color } : undefined}>{item.name}</span>}
        description={item.description}
      />

      <p className="max-w-measure font-serif text-sm leading-relaxed">
        {rule && item.rule
          ? t("awardedAutomatically", {
              rule: rule.toLowerCase(),
              threshold: item.rule.threshold
            })
          : t("awardedByHand")}
      </p>

      <section>
        <h2 className="mb-1 flex items-baseline gap-2 border-b border-border pb-3 text-xs font-medium tracking-[0.14em] text-muted-foreground uppercase">
          {t("whoHasIt")} <span className="tnum">{item.awardedCount}</span>
        </h2>

        <div className="divide-y divide-border">
          {holders.length === 0 ? (
            <EmptyState title={t("nobodyYet")} className="py-8" />
          ) : (
            holders.map((holder) => (
              <Link
                key={holder.username}
                href={`/u/${holder.username}`}
                className="group flex items-center gap-3 py-3"
              >
                <Avatar name={holder.name} src={holder.image} size="sm" />
                <span className="flex-1 font-serif text-sm underline-offset-4 group-hover:underline">
                  {holder.name}
                </span>
                <span className="text-xs text-muted-foreground">
                  <TimeAgo date={holder.awardedAt} />
                </span>
              </Link>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
