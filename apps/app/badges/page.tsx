import { Award, Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card, EmptyState } from "@/components/ui/card";
import { listBadges, METRICS, type Metric } from "@/lib/badges";
import { getViewer } from "@/lib/permissions";
import { cn, formatCount } from "@/lib/utils";

export const metadata: Metadata = { title: "Бейджи" };

function ruleText(rule: { metric: string; threshold: number } | null): string | null {
  if (!rule) return null;
  const label = METRICS[rule.metric as Metric];
  return label ? `${label}: ${rule.threshold}` : null;
}

export default async function BadgesPage() {
  const viewer = await getViewer();
  const badges = await listBadges(viewer);

  const mine = badges.filter((item) => item.owned).length;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Award className="size-5" /> Бейджи
        </h1>
        {viewer.user ? (
          <p className="text-sm text-muted-foreground">
            у вас {mine} из {badges.length}
          </p>
        ) : null}
      </div>

      {badges.length === 0 ? (
        <Card>
          <EmptyState
            title="Бейджей пока нет"
            description="Администратор ещё не завёл ни одного."
          />
        </Card>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {badges.map((item) => (
            <Card
              key={item.slug}
              className={cn("p-4", item.owned && "border-success/40 bg-success/5")}
            >
              <div className="flex items-start justify-between gap-2">
                <Link
                  href={`/badges/${item.slug}`}
                  className="font-medium hover:text-primary"
                  style={item.color ? { color: item.color } : undefined}
                >
                  {item.name}
                </Link>

                {item.owned ? (
                  <Badge tone="success">
                    <Check className="size-3" /> есть
                  </Badge>
                ) : null}
              </div>

              <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>

              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {ruleText(item.rule) ? (
                  <Badge tone="outline">{ruleText(item.rule)}</Badge>
                ) : (
                  <Badge tone="outline">выдаётся вручную</Badge>
                )}
                <span>
                  {item.awardedCount === 0
                    ? "ни у кого"
                    : `у ${formatCount(item.awardedCount, ["участника", "участников", "участников"])}`}
                </span>
              </p>
            </Card>
          ))}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Автоматические бейджи выдаются сами, когда счётчик достигает порога: сразу после события и,
        для бейджей за время, ежедневным обходом.
      </p>
    </div>
  );
}
