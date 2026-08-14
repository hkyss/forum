"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * Счётчик непрочитанного. Первое значение приходит с сервера при рендере, потом
 * поток SSE присылает обновления — опроса по таймеру нет.
 */
export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const [unread, setUnread] = useState(initialUnread);

  useEffect(() => {
    const source = new EventSource("/api/notifications/stream");

    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { unread?: number };
        if (typeof payload.unread === "number") setUnread(payload.unread);
      } catch {
        // Некорректное событие пропускаем: счётчик просто не обновится.
      }
    };

    // Браузер переподключается сам; закрывать поток вручную не нужно.
    return () => source.close();
  }, []);

  return (
    <Link
      href="/notifications"
      aria-label={unread > 0 ? `Уведомления, непрочитанных: ${unread}` : "Уведомления"}
      className="relative inline-flex size-9 items-center justify-center rounded-md hover:bg-muted"
    >
      <Bell className="size-4" />
      {unread > 0 ? (
        <span
          className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center
                     rounded-full bg-primary px-1 text-[10px] font-semibold leading-4
                     text-primary-foreground"
        >
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
