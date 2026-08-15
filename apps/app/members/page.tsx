import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PageHeading } from "@/components/forum/page-heading";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Badge, EmptyState } from "@/components/ui/card";
import { db } from "@/lib/db";
import { user } from "@/lib/db/schema";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("members") };
}

export default async function MembersPage() {
  const [viewer, settings, t, nav, roles] = await Promise.all([
    getViewer(),
    getSettings(),
    getTranslations("members"),
    getTranslations("nav"),
    getTranslations("roles")
  ]);

  // A members-only forum does not show the member list to outsiders.
  if (settings.membersOnly && !viewer.user) {
    return <EmptyState title={t("listClosed")} description={t("listClosedHint")} />;
  }

  const members = await db
    .select({
      username: user.username,
      name: user.name,
      image: user.image,
      role: user.role,
      reputation: user.reputation,
      postsCount: user.postsCount,
      createdAt: user.createdAt,
      banned: user.banned
    })
    .from(user)
    .where(eq(user.emailVerified, true))
    .orderBy(desc(user.reputation), desc(user.postsCount))
    .limit(100);

  return (
    <div className="space-y-6">
      <PageHeading title={nav("members")} />

      <div className="divide-y divide-border">
        {members.length === 0 ? (
          <EmptyState title={t("empty")} />
        ) : (
          members.map((member) => (
            <Link
              key={member.username}
              href={`/u/${member.username}`}
              className="group flex items-center gap-3 py-3.5"
            >
              <Avatar name={member.name} src={member.image} size="sm" />

              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-2 font-serif text-sm font-medium">
                  <span className="underline-offset-4 group-hover:underline">{member.name}</span>
                  {member.role === "admin" || member.role === "moderator" ? (
                    <Badge tone="outline">{roles(member.role)}</Badge>
                  ) : null}
                  {member.banned ? <Badge tone="danger">{t("banned")}</Badge> : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  <span className="tnum">@{member.username}</span> · {t("since")}{" "}
                  <TimeAgo date={member.createdAt} />
                </p>
              </div>

              <div className="text-right text-xs text-muted-foreground">
                <div className="tnum text-foreground">{member.reputation}</div>
                <div>{t("reputation")}</div>
              </div>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
