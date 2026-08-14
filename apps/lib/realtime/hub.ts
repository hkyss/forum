import { sql as rawSql } from "../db";

/**
 * Живые события форума. Postgres рассылает их через NOTIFY, а процесс держит
 * ровно одно подключение LISTEN и раздаёт полученное открытым SSE-соединениям.
 *
 * Один LISTEN на процесс, а не на читателя — иначе сотня открытых вкладок
 * превращается в сотню соединений к БД и упирается в max_connections.
 */
export const CHANNEL = "forum_events";

export type ForumEvent =
  | { kind: "notification"; userId: string; unread: number }
  | { kind: "post"; topicId: string; position: number };

type Listener = (event: ForumEvent) => void;

const globalForHub = globalThis as unknown as {
  __forumHub?: { listeners: Set<Listener>; started: boolean };
};

function hub() {
  globalForHub.__forumHub ??= { listeners: new Set(), started: false };
  return globalForHub.__forumHub;
}

async function ensureListening(): Promise<void> {
  const current = hub();
  if (current.started) return;
  current.started = true;

  try {
    await rawSql.listen(CHANNEL, (payload: string) => {
      let event: ForumEvent;
      try {
        event = JSON.parse(payload) as ForumEvent;
      } catch {
        return;
      }
      for (const listener of current.listeners) listener(event);
    });
  } catch (error) {
    current.started = false;
    console.error("[realtime] не удалось подписаться на канал", error);
  }
}

export async function subscribe(listener: Listener): Promise<() => void> {
  await ensureListening();
  const current = hub();
  current.listeners.add(listener);
  return () => current.listeners.delete(listener);
}

/** Отправка события. Молча ничего не делает, если БД недоступна. */
export async function publish(event: ForumEvent): Promise<void> {
  try {
    await rawSql`select pg_notify(${CHANNEL}, ${JSON.stringify(event)})`;
  } catch (error) {
    console.error("[realtime] не удалось отправить событие", error);
  }
}
