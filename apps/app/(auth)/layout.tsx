import type { ReactNode } from "react";
import { getSettings } from "@/lib/settings";

/**
 * The door. A sign-in form is the narrowest thing on the forum and the page it stands on is
 * the widest, so the width beside it goes to the only thing worth saying to someone who is not
 * inside yet: whose forum this is, and what it is about. Below the breakpoint the two stack and
 * the answer comes first, above the fields.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const settings = await getSettings();

  return (
    <div className="grid items-start gap-x-16 gap-y-8 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]">
      <div className="md:pt-3">
        <p className="font-serif text-3xl leading-tight font-semibold tracking-tight">
          {settings.forumName}
        </p>
        {settings.forumDescription ? (
          <p className="mt-3 max-w-measure font-serif leading-relaxed text-muted-foreground">
            {settings.forumDescription}
          </p>
        ) : null}
      </div>

      <div>{children}</div>
    </div>
  );
}
