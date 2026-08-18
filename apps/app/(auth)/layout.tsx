import type { ReactNode } from "react";
import { getSettings } from "@/lib/settings";

/**
 * The door. A sign-in form is the narrowest thing on the forum, so it stands in the middle of the
 * page rather than off to one side, and the only thing worth saying to someone who is not inside
 * yet — whose forum this is, and what it is about — stands above it, in the same column.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const settings = await getSettings();

  return (
    <div className="mx-auto flex w-full max-w-form flex-col gap-8 py-4">
      <div className="text-center">
        <p className="font-serif text-3xl leading-tight font-semibold tracking-tight">
          {settings.forumName}
        </p>
        {settings.forumDescription ? (
          <p className="mt-3 font-serif leading-relaxed text-muted-foreground">
            {settings.forumDescription}
          </p>
        ) : null}
      </div>

      <div>{children}</div>
    </div>
  );
}
