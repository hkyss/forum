"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { setBotModeAction } from "@/app/actions/admin-bots";
import { useServerError } from "@/components/server-error";
import { Select } from "@/components/ui/input";

const MODES = ["off", "observing", "active"] as const;

/**
 * The one control a moderator's day may depend on, so it sits in the list rather than behind
 * the editor: switching a misfiring bot off should not require reading its conditions first.
 */
export function BotMode({ id, mode }: { id: string; mode: (typeof MODES)[number] }) {
  const t = useTranslations("bots");
  const serverError = useServerError();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Select
      className="h-8 w-40 text-xs"
      value={mode}
      disabled={pending}
      aria-label={t("mode")}
      onChange={(event) => {
        const next = event.target.value;
        startTransition(async () => {
          const result = await setBotModeAction(id, next);
          if (!result.ok) {
            toast.error(serverError(result.error));
            return;
          }
          router.refresh();
        });
      }}
    >
      {MODES.map((value) => (
        <option key={value} value={value}>
          {t(`modes.${value}`)}
        </option>
      ))}
    </Select>
  );
}
