import { sql as rawSql } from "../db";

/**
 * The forum's live events. Postgres distributes them over NOTIFY, and the process holds
 * exactly one LISTEN connection and hands what arrives to the open SSE connections.
 *
 * One LISTEN per process rather than per reader — otherwise a hundred open tabs become a
 * hundred database connections and run into max_connections.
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
    console.error("[realtime] could not subscribe to the channel", error);
  }
}

export async function subscribe(listener: Listener): Promise<() => void> {
  await ensureListening();
  const current = hub();
  current.listeners.add(listener);
  return () => current.listeners.delete(listener);
}

/** Sending an event. It silently does nothing if the database is unavailable. */
export async function publish(event: ForumEvent): Promise<void> {
  try {
    await rawSql`select pg_notify(${CHANNEL}, ${JSON.stringify(event)})`;
  } catch (error) {
    console.error("[realtime] could not send the event", error);
  }
}
