import { Shield } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";

/**
 * The moderator's way into the queue, with a count of what is waiting there. The count is
 * whatever the server saw on this render: the queue changes slowly, and a moderator opens it
 * from the page they are already on.
 */
export function ModerationLink({ pending, label }: { pending: number; label: string }) {
  const t = useTranslations("common");

  return (
    <Link
      href="/moderation"
      aria-label={pending > 0 ? t("withPending", { label, count: pending }) : label}
      className="relative inline-flex size-9 items-center justify-center rounded-md hover:bg-muted"
    >
      <Shield className="size-4" />
      {pending > 0 ? (
        <span
          className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center
                     rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4
                     text-destructive-foreground"
        >
          {pending > 99 ? "99+" : pending}
        </span>
      ) : null}
    </Link>
  );
}
