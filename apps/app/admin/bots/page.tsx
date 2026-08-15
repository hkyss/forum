import { asc } from "drizzle-orm";
import { Bot } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BotCreate } from "@/components/admin/bot-create";
import { BotMode } from "@/components/admin/bot-mode";
import { Badge, Card, EmptyState } from "@/components/ui/card";
import { adminListBots } from "@/lib/admin/bots";
import { messageKey } from "@/lib/bots/labels";
import { db } from "@/lib/db";
import { category, tag } from "@/lib/db/schema";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("bots");
  return { title: t("title"), robots: { index: false } };
}

export default async function AdminBotsPage() {
  const [t, bots, categories, tags] = await Promise.all([
    getTranslations("bots"),
    adminListBots(),
    db.select({ id: category.id, name: category.name }).from(category).orderBy(asc(category.name)),
    db.select({ id: tag.id, name: tag.name }).from(tag).orderBy(asc(tag.name))
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Bot className="size-5" /> {t("title")}
        </h1>
        <BotCreate categories={categories} tags={tags} />
      </div>

      <p className="text-sm text-muted-foreground">{t("intro")}</p>

      {bots.length === 0 ? (
        <Card>
          <EmptyState title={t("empty")} description={t("emptyHint")} />
        </Card>
      ) : (
        <Card className="divide-y divide-border">
          {bots.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {/* basis-64: without a basis the text column shrinks to nothing instead of
                  letting the mode control wrap under it on a narrow screen. */}
              <div className="min-w-0 flex-1 basis-64">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  <Link href={`/admin/bots/${item.id}`} className="hover:text-primary">
                    {item.name}
                  </Link>
                  <Badge tone="outline">{t(`triggers.${item.trigger}`)}</Badge>
                  {item.isPreinstalled ? <Badge>{t("preinstalled")}</Badge> : null}
                </p>

                <p className="mt-1 text-xs text-muted-foreground">
                  {item.conditions
                    .map((condition) => t(`conditionKinds.${messageKey(condition.kind)}`))
                    .join(" · ") || t("noConditions")}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {item.actions
                    .map((action) => t(`actionKinds.${messageKey(action.kind)}`))
                    .join(" · ") || t("noActions")}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground">
                  {t("findings", { count: item.findings })}
                </span>
                <BotMode id={item.id} mode={item.mode} />
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
