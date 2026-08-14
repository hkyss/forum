import { FolderTree, Settings2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getViewer } from "@/lib/permissions";

/**
 * Проверка прав на весь раздел разом. notFound, а не запрет: существование
 * админки не должно подтверждаться тому, кому она не положена.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const viewer = await getViewer();
  if (viewer.role !== "admin") notFound();

  return (
    <div className="space-y-5">
      <nav className="flex flex-wrap gap-1 border-b border-border pb-3 text-sm">
        <Link
          href="/admin"
          className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Settings2 className="size-4" /> Настройки
        </Link>
        <Link
          href="/admin/categories"
          className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <FolderTree className="size-4" /> Категории
        </Link>
      </nav>

      {children}
    </div>
  );
}
