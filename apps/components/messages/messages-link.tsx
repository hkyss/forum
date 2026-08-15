import { Mail } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";

/**
 * A link to the conversations with a count of unread ones. The count comes from the server
 * on every page render: a live stream is not needed here, and an extra connection per tab
 * is needed even less.
 */
export function MessagesLink({ unread, label }: { unread: number; label: string }) {
  const t = useTranslations("common");

  return (
    <Link
      href="/messages"
      aria-label={unread > 0 ? t("withUnread", { label, count: unread }) : label}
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
