import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * One grey bar standing in for a line of text that has not arrived yet.
 *
 * It is drawn in `bg-muted` and nothing else: a skeleton is scaffolding, and scaffolding
 * that is more visible than the building draws the eye to the wait rather than away from it.
 * The pulse is left to `motion-safe`, because a page of things throbbing in unison is
 * exactly what a reader who turned animation off asked not to be shown.
 */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      className={cn("motion-safe:animate-pulse rounded-sm bg-muted", className)}
      {...props}
    />
  );
}

/**
 * The frame around a screenful of skeletons. The shapes themselves are hidden from assistive
 * technology — a reader who is being read to has no use for the outline of a list — so the
 * wait has to be said in a word instead, once, where a screen reader will pick it up.
 */
export function SkeletonScreen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
