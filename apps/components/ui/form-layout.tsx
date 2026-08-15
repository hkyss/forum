import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/*
 * Forms on a page as wide as this one.
 *
 * Every page stands between the same two lines, and a form is the one thing that cannot simply
 * be stretched to them: an input the width of the page is tiring to fill in, a label that far
 * from its field belongs to nothing, and the eye loses the column on the way back down.
 *
 * So a wide form spends the width sideways rather than on the fields. What a group of fields
 * is, and what it is for, stands to the left of the controls it explains; the controls keep
 * the width a hand actually works at. Below the breakpoint the two columns fall into one and
 * it is the ordinary stacked form again.
 */
const COLUMNS = "grid gap-x-12 gap-y-4 md:grid-cols-[minmax(0,15rem)_minmax(0,44rem)]";

/** One group of a long form: its name and explanation, then its controls. */
export function FormSection({
  title,
  description,
  children,
  className
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn(COLUMNS, "border-t border-border py-8 first:border-t-0", className)}>
      <div>
        <h2 className="font-serif text-base leading-tight font-medium">{title}</h2>
        {description ? (
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>

      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}

/**
 * The buttons of a form that runs across several sections. They stand under the fields they
 * submit, not under the whole width of the page — a save button on the far right of an empty
 * line is hard to connect to anything.
 */
export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn(COLUMNS, "border-t border-border pt-6")}>
      <div className="hidden md:block" />
      <div className={cn("flex justify-end gap-2", className)}>{children}</div>
    </div>
  );
}

/**
 * A page that is nothing but one form. The title steps out of the way — to the left of the
 * fields rather than above them — and takes with it whatever the page has to say about what
 * is being filled in.
 */
export function FormPage({
  title,
  description,
  aside,
  children,
  className
}: {
  title: ReactNode;
  description?: ReactNode;
  /** What the form is about: a preview of the thing being reported, a note, a warning. */
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(COLUMNS, "gap-y-6", className)}>
      <div>
        <h1 className="font-serif text-2xl leading-tight font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-1.5 font-serif text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
        {aside ? <div className="mt-6 space-y-3">{aside}</div> : null}
      </div>

      <div className="min-w-0 space-y-4">{children}</div>
    </div>
  );
}
