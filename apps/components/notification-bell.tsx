"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

/**
 * The unread counter. The first value arrives from the server on render, then an SSE stream
 * pushes updates — nothing polls on a timer.
 */
export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const t = useTranslations("common");
  const nav = useTranslations("nav");
  const [unread, setUnread] = useState(initialUnread);

  useEffect(() => {
    const source = new EventSource("/api/notifications/stream");

    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { unread?: number };
        if (typeof payload.unread === "number") setUnread(payload.unread);
      } catch {
        // A malformed event is skipped: the counter simply does not update.
      }
    };

    // The browser reconnects by itself; the stream needs no manual closing.
    return () => source.close();
  }, []);

  return (
    <Link
      href="/notifications"
      aria-label={
        unread > 0
          ? t("withUnread", { label: nav("notifications"), count: unread })
          : nav("notifications")
      }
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
