import { Mail } from "lucide-react";
import Link from "next/link";

/**
 * Ссылка на переписку со счётчиком непрочитанных диалогов. Счётчик приходит с
 * сервера при каждом рендере страницы: живой поток здесь не нужен, а лишнее
 * соединение на каждую вкладку — нужно ещё меньше.
 */
export function MessagesLink({ unread, label }: { unread: number; label: string }) {
  return (
    <Link
      href="/messages"
      aria-label={unread > 0 ? `${label}, непрочитанных: ${unread}` : label}
      className="relative inline-flex size-9 items-center justify-center rounded-md hover:bg-muted"
    >
      <Mail className="size-4" />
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
