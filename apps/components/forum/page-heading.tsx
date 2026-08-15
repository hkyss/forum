import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The title of a page. Set in the serif, like every other piece of writing on the site, and
 * separated from what follows by a rule rather than by a box.
 */
export function PageHeading({
  title,
  description,
  action,
  className
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-3 border-b border-border pb-5",
        className
      )}
    >
      <div className="min-w-0">
        <h1 className="font-serif text-2xl leading-tight font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-1.5 max-w-measure font-serif text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
