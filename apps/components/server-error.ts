"use client";

import { useTranslations } from "next-intl";
import type { ForumError } from "@/lib/errors";

/**
 * Turns a refusal from the server into a sentence the reader can read.
 *
 * The server names the reason and the catalogue words it (see lib/errors.ts), so this is the
 * one place where the two meet on the client. It exists as a hook rather than a plain function
 * because the wording depends on the reader's language, and that is only known inside the tree.
 */
export function useServerError(): (error: ForumError) => string {
  const t = useTranslations("serverErrors");

  // The key is a member of a union the catalogue is tested against, so the lookup cannot miss —
  // but its type is not a literal here, which is all the cast is for.
  return (error) => t(error.key as never, error.params as never);
}
