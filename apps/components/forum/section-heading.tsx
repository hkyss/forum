import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The heading above a list. Set small, spaced and quiet in the grotesque: it is a label the
 * engine put there, and its job is to name the column without competing with the titles
 * underneath it — which are the words people actually wrote.
 */
export function SectionHeading({
  title,
  action,
  className
}: {
  title: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-1 flex min-h-9 items-center justify-between gap-3 border-b border-border pb-3",
        className
      )}
    >
      <h2 className="text-xs font-medium tracking-[0.14em] text-muted-foreground uppercase">
        {title}
      </h2>
      {action}
    </div>
  );
}
