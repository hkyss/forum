import { asc } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BotEditor } from "@/components/admin/bot-editor";
import type { BotFormDraft } from "@/components/admin/bot-form";
import { TimeAgo } from "@/components/forum/time-ago";
import { Badge, Card, EmptyState } from "@/components/ui/card";
import { adminBotFindings, adminGetBot } from "@/lib/admin/bots";
import { db } from "@/lib/db";
import { category, tag } from "@/lib/db/schema";

export async function generateMetadata({
  params
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const bot = await adminGetBot((await params).id);
  return { title: bot?.name ?? "", robots: { index: false } };
}

export default async function AdminBotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, bot] = await Promise.all([getTranslations("bots"), adminGetBot(id)]);
  if (!bot) notFound();

  const [categories, tags, findings] = await Promise.all([
    db.select({ id: category.id, name: category.name }).from(category).orderBy(asc(category.name)),
    db.select({ id: tag.id, name: tag.name }).from(tag).orderBy(asc(tag.name)),
    adminBotFindings(id)
  ]);

  const draft: BotFormDraft = {
    name: bot.name,
    explanation: bot.explanation ?? "",
    trigger: bot.trigger,
    mode: bot.mode,
    conditions: bot.conditions.map((condition) => ({
      kind: condition.kind,
      numberValue: condition.numberValue ?? null,
      flagValue: condition.flagValue ?? null,
      textValues: condition.textValues ?? [],
      categoryIds: condition.categoryIds ?? [],
      tagIds: condition.tagIds ?? []
    })),
    actions: bot.actions.map((action) => ({
      kind: action.kind,
      reason: action.reason ?? null,
      targetCategoryId: action.targetCategoryId ?? null,
      note: action.note ?? null
    }))
  };

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/bots" className="text-sm text-muted-foreground hover:text-foreground">
          ← {t("title")}
        </Link>
        <h1 className="mt-1 text-xl font-semibold">{bot.name}</h1>
        {bot.explanationKey ? (
          <p className="mt-1 text-xs text-muted-foreground">{t("explanationKeyHint")}</p>
        ) : null}
      </div>

      <BotEditor
        id={bot.id}
        initial={draft}
        isPreinstalled={bot.isPreinstalled}
        categories={categories}
        tags={tags}
      />

      <section className="space-y-2">
        <h2 className="text-sm font-medium">{t("whatItCaught")}</h2>
        <p className="text-xs text-muted-foreground">
          {bot.mode === "observing" ? t("whatItWouldCatch") : t("whatItCaughtHint")}
        </p>

        <Card className="divide-y divide-border">
          {findings.length === 0 ? (
            <EmptyState title={t("nothingCaught")} className="py-8" />
          ) : (
            findings.map((finding) => (
              <div key={finding.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
                <Badge tone={finding.state === "observed" ? "outline" : "warning"}>
                  {t(`states.${finding.state}`)}
                </Badge>
                <span className="text-muted-foreground">
                  {t(`targets.${finding.targetType}`)}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">
                  <TimeAgo date={finding.createdAt} />
                </span>
              </div>
            ))
          )}
        </Card>
      </section>
    </div>
  );
}
