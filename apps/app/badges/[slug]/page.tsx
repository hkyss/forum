import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Card, EmptyState } from "@/components/ui/card";
import { badgeHolders, listBadges, METRICS, type Metric } from "@/lib/badges";
import { getViewer } from "@/lib/permissions";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const viewer = await getViewer();
  const item = (await listBadges(viewer)).find((badge) => badge.slug === slug);

  return item ? { title: item.name, description: item.description } : {};
}

export default async function BadgePage({ params }: Props) {
  const { slug } = await params;
  const viewer = await getViewer();

  const item = (await listBadges(viewer)).find((badge) => badge.slug === slug);
  if (!item) notFound();

  const holders = await badgeHolders(slug);
  const rule = item.rule ? METRICS[item.rule.metric as Metric] : null;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link
        href="/badges"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Все бейджи
      </Link>

      <Card className="p-5">
        <h1
          className="text-xl font-semibold"
          style={item.color ? { color: item.color } : undefined}
        >
          {item.name}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>

        <p className="mt-3 text-sm">
          {rule && item.rule
            ? `Выдаётся автоматически, когда «${rule.toLowerCase()}» достигает ${item.rule.threshold}.`
            : "Выдаётся вручную администратором."}
        </p>
      </Card>

      <section>
        <h2 className="mb-2 text-sm font-medium">У кого есть: {item.awardedCount}</h2>

        <Card className="divide-y divide-border">
          {holders.length === 0 ? (
            <EmptyState title="Пока ни у кого" className="py-8" />
          ) : (
            holders.map((holder) => (
              <Link
                key={holder.username}
                href={`/u/${holder.username}`}
                className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40"
              >
                <Avatar name={holder.name} src={holder.image} size="sm" />
                <span className="flex-1 text-sm">{holder.name}</span>
                <span className="text-xs text-muted-foreground">
                  <TimeAgo date={holder.awardedAt} />
                </span>
              </Link>
            ))
          )}
        </Card>
      </section>
    </div>
  );
}
