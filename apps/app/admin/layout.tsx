import { Bot, FolderTree, Mail, Settings2, Ticket } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { getViewer } from "@/lib/permissions";

const TAB =
  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground";

/**
 * One permission check for the whole section. notFound rather than forbidden: the existence
 * of an admin panel should not be confirmed to someone who has no business there.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const [viewer, t] = await Promise.all([getViewer(), getTranslations("nav")]);
  if (viewer.role !== "admin") notFound();

  return (
    <div className="space-y-5">
      <nav className="flex flex-wrap gap-1 border-b border-border pb-3 text-sm">
        <Link href="/admin" className={TAB}>
          <Settings2 className="size-4" /> {t("settings")}
        </Link>
        <Link href="/admin/categories" className={TAB}>
          <FolderTree className="size-4" /> {t("categories")}
        </Link>
        <Link href="/admin/bots" className={TAB}>
          <Bot className="size-4" /> {t("bots")}
        </Link>
        <Link href="/admin/invites" className={TAB}>
          <Ticket className="size-4" /> {t("invites")}
        </Link>
        <Link href="/admin/email" className={TAB}>
          <Mail className="size-4" /> {t("email")}
        </Link>
      </nav>

      {children}
    </div>
  );
}
