import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { TimeAgo } from "@/components/forum/time-ago";
import { Avatar } from "@/components/ui/avatar";
import { Badge, Card, EmptyState } from "@/components/ui/card";
import { db } from "@/lib/db";
import { user } from "@/lib/db/schema";
import { getViewer } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "Участники" };

const ROLE_LABEL: Partial<Record<string, string>> = {
  admin: "Админ",
  moderator: "Модератор"
};

export default async function MembersPage() {
  const [viewer, settings] = await Promise.all([getViewer(), getSettings()]);

  // Закрытый форум не показывает список участников посторонним.
  if (settings.membersOnly && !viewer.user) {
    return (
      <Card>
        <EmptyState
          title="Список участников закрыт"
          description="Войдите, чтобы увидеть, кто здесь состоит."
        />
      </Card>
    );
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
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">Участники</h1>

      <Card className="divide-y divide-border">
        {members.length === 0 ? (
          <EmptyState title="Пока никого нет" />
        ) : (
          members.map((member) => (
            <Link
              key={member.username}
              href={`/u/${member.username}`}
              className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40"
            >
              <Avatar name={member.name} src={member.image} size="sm" />

              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {member.name}
                  {ROLE_LABEL[member.role] ? (
                    <Badge tone="primary">{ROLE_LABEL[member.role]}</Badge>
                  ) : null}
                  {member.banned ? <Badge tone="danger">Забанен</Badge> : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  @{member.username} · с <TimeAgo date={member.createdAt} />
                </p>
              </div>

              <div className="text-right text-xs text-muted-foreground">
                <div className="font-medium text-foreground">{member.reputation}</div>
                <div>репутация</div>
              </div>
            </Link>
          ))
        )}
      </Card>
    </div>
  );
}
