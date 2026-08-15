"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateMailPreferencesAction } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { Field, Select, Switch } from "@/components/ui/input";
import { useServerError } from "@/components/server-error";

export type MailPreferences = {
  emailNotifications: boolean;
  digestEnabled: boolean;
  digestFrequency: "daily" | "weekly";
};

export function MailForm({ preferences }: { preferences: MailPreferences }) {
  const t = useTranslations("settings");
  const serverError = useServerError();
  const common = useTranslations("common");
  const router = useRouter();
  const [draft, setDraft] = useState(preferences);
  const [pending, startTransition] = useTransition();

  function save() {
    startTransition(async () => {
      const result = await updateMailPreferencesAction(draft);
      toast[result.ok ? "success" : "error"](result.ok ? t("saved") : serverError(result.error));
      if (result.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <label className="flex items-start justify-between gap-4">
        <span>
          <span className="text-sm font-medium">{t("mailReplies")}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{t("mailRepliesHint")}</span>
        </span>
        <Switch
          checked={draft.emailNotifications}
          onCheckedChange={(value) => setDraft({ ...draft, emailNotifications: value })}
        />
      </label>

      <label className="flex items-start justify-between gap-4">
        <span>
          <span className="text-sm font-medium">{t("digest")}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{t("digestHint")}</span>
        </span>
        <Switch
          checked={draft.digestEnabled}
          onCheckedChange={(value) => setDraft({ ...draft, digestEnabled: value })}
        />
      </label>

      {draft.digestEnabled ? (
        <Field label={t("howOften")} htmlFor="digest-frequency">
          <Select
            id="digest-frequency"
            value={draft.digestFrequency}
            onChange={(event) =>
              setDraft({
                ...draft,
                digestFrequency: event.target.value as MailPreferences["digestFrequency"]
              })
            }
          >
            <option value="daily">{t("daily")}</option>
            <option value="weekly">{t("weekly")}</option>
          </Select>
        </Field>
      ) : null}

      <div className="flex justify-end">
        <Button onClick={save} disabled={pending}>
          {pending ? t("saving") : common("save")}
        </Button>
      </div>
    </div>
  );
}
