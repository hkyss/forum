import { Award, CalendarDays, Globe, MapPin, MessageSquare } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TimeAgo } from "@/components/forum/time-ago";
import { ProfileActions } from "@/components/messages/profile-actions";
import { Avatar } from "@/components/ui/avatar";
import { ignoredBy } from "@/lib/messaging/queries";
import { Alert, Badge, Card, EmptyState } from "@/components/ui/card";
import { getProfile, recentActivity } from "@/lib/forum/profile";
import { getViewer } from "@/lib/permissions";
import { formatCount, truncate } from "@/lib/utils";

type Props = { params: Promise<{ username: string }> };

const ROLE_LABEL: Partial<Record<string, string>> = {
  admin: "Админ",
  moderator: "Модератор"
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const profile = await getProfile(username);
  if (!profile) return {};

  return {
    title: profile.name,
    description: profile.bio ?? `Профиль участника @${profile.username}`,
    alternates: { canonical: `/u/${profile.username}` }
  };
}

export default async function ProfilePage({ params }: Props) {
  const { username } = await params;
  const viewer = await getViewer();

  const profile = await getProfile(username);
  if (!profile) notFound();

  const activity = await recentActivity(viewer, profile.id);
  const isSelf = viewer.user?.id === profile.id;
  const ignoring = viewer.user ? await ignoredBy(viewer.user.id) : new Set<string>();

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar name={profile.name} src={profile.image} size="xl" />

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{profile.name}</h1>
              {ROLE_LABEL[profile.role] ? (
                <Badge tone="primary">{ROLE_LABEL[profile.role]}</Badge>
              ) : null}
              {profile.banned ? <Badge tone="danger">Забанен</Badge> : null}
            </div>

            <p className="text-sm text-muted-foreground">@{profile.username}</p>

            {profile.bio ? <p className="mt-2 text-sm">{profile.bio}</p> : null}

            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <CalendarDays className="size-3.5" /> с <TimeAgo date={profile.createdAt} />
              </span>
              {profile.location ? (
                <span className="flex items-center gap-1">
                  <MapPin className="size-3.5" /> {profile.location}
                </span>
              ) : null}
              {profile.website ? (
                <a
                  href={profile.website}
                  rel="nofollow noopener noreferrer"
                  target="_blank"
                  className="flex items-center gap-1 hover:text-foreground"
                >
                  <Globe className="size-3.5" /> сайт
                </a>
              ) : null}
            </div>
          </div>

          {isSelf ? (
            <Link
              href="/settings"
              className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
            >
              Настройки
            </Link>
          ) : viewer.user ? (
            <ProfileActions
              userId={profile.id}
              username={profile.username}
              ignored={ignoring.has(profile.id)}
              canIgnore={profile.role !== "admin" && profile.role !== "moderator"}
            />
          ) : null}
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-4">
          {(
            [
              ["Репутация", profile.reputation],
              ["Темы", profile.topicsCount],
              ["Сообщения", profile.postsCount],
              ["Решения", profile.solutionsCount]
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-lg font-semibold">{value.toLocaleString("ru")}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {profile.mutedUntil && profile.mutedUntil.getTime() > Date.now() ? (
        <Alert tone="warning">
          Участник в муте до {profile.mutedUntil.toLocaleString("ru")} — читать может, писать нет.
        </Alert>
      ) : null}

      {profile.badges.length ? (
        <Card className="p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-medium">
            <Award className="size-4" /> Бейджи
          </h2>
          <div className="flex flex-wrap gap-2">
            {profile.badges.map((item) => (
              <span
                key={item.slug}
                title={item.description}
                className="rounded-md border border-border px-2.5 py-1 text-xs"
              >
                {item.name}
              </span>
            ))}
          </div>
        </Card>
      ) : null}

      <section>
        <h2 className="mb-2 flex items-center gap-2 text-sm font-medium">
          <MessageSquare className="size-4" /> Последняя активность
        </h2>

        <Card className="divide-y divide-border">
          {activity.length === 0 ? (
            <EmptyState title="Пока ничего не написано" className="py-10" />
          ) : (
            activity.map((item) => (
              <div key={item.postId} className="px-4 py-3">
                <Link
                  href={`/t/${item.topicSlug}#post-${item.position}`}
                  className="text-sm font-medium hover:text-primary"
                >
                  {item.topicTitle}
                </Link>
                <p className="mt-1 text-sm text-muted-foreground">{truncate(item.excerpt, 160)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  <TimeAgo date={item.createdAt} />
                </p>
              </div>
            ))
          )}
        </Card>
      </section>

      <p className="text-center text-xs text-muted-foreground">
        {formatCount(profile.postsCount, ["сообщение", "сообщения", "сообщений"])} за всё время
      </p>
    </div>
  );
}
