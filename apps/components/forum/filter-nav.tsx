import Link from "next/link";
import { cn } from "@/lib/utils";

export type FilterItem = { href: string; label: string; active: boolean };

/**
 * The row of orderings above a list. Plain links, marked by an underline rather than by a
 * filled tab: the selected one has to be obvious without a second background colour joining
 * the page.
 */
export function FilterNav({ items }: { items: FilterItem[] }) {
  return (
    <nav className="flex flex-wrap gap-4 border-b border-border pb-3 text-sm">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={cn(
            "underline-offset-4 hover:underline",
            item.active ? "font-medium text-foreground underline" : "text-muted-foreground"
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
