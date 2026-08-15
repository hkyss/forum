"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateSettingsAction } from "@/app/actions/admin";
import { useServerError } from "@/components/server-error";
import { Button } from "@/components/ui/button";
import { Field, Switch, Textarea } from "@/components/ui/input";
import type { Settings } from "@/lib/settings";

export type EmailSettings = Pick<Settings, "emailEnabled" | "emailAllowlist">;

/**
 * The two controls over outgoing mail. The allowlist is edited as lines rather than as chips:
 * it is normally either empty or pasted in whole when a copy of the forum is set up, and both
 * of those are faster in a text box than in a list of fields.
 */
export function EmailSettingsForm({ settings }: { settings: EmailSettings }) {
  const t = useTranslations("adminEmail");
  const common = useTranslations("common");
  const serverError = useServerError();
  const [enabled, setEnabled] = useState(settings.emailEnabled);
  const [allowlist, setAllowlist] = useState(settings.emailAllowlist.join("\n"));
  const [pending, startTransition] = useTransition();

  function save() {
    startTransition(async () => {
      const result = await updateSettingsAction({
        emailEnabled: enabled,
        emailAllowlist: allowlist
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
      });
      toast[result.ok ? "success" : "error"](result.ok ? t("saved") : serverError(result.error));
    });
  }

  return (
    <div className="space-y-5">
      {/* Whether the forum writes at all, and whom it may write to: two halves of one question,
          so they stand beside each other rather than one under the other. */}
      <div className="grid items-start gap-x-12 gap-y-5 md:grid-cols-2">
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="text-sm font-medium">{t("sendingEnabled")}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {t("sendingEnabledHint")}
            </span>
          </span>
          <Switch checked={enabled} onCheckedChange={setEnabled} />
        </label>

        <Field label={t("allowlist")} htmlFor="emailAllowlist" hint={t("allowlistHint")}>
          <Textarea
            id="emailAllowlist"
            rows={5}
            spellCheck={false}
            placeholder={t("allowlistPlaceholder")}
            value={allowlist}
            onChange={(event) => setAllowlist(event.target.value)}
          />
        </Field>
      </div>

      <div className="flex justify-end">
        <Button onClick={save} disabled={pending}>
          {pending ? t("saving") : common("save")}
        </Button>
      </div>
    </div>
  );
}
