"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateMailPreferencesAction } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { Field, Select, Switch } from "@/components/ui/input";

export type MailPreferences = {
  emailNotifications: boolean;
  digestEnabled: boolean;
  digestFrequency: "daily" | "weekly";
};

export function MailForm({ preferences }: { preferences: MailPreferences }) {
  const router = useRouter();
  const [draft, setDraft] = useState(preferences);
  const [pending, startTransition] = useTransition();

  function save() {
    startTransition(async () => {
      const result = await updateMailPreferencesAction(draft);
      toast[result.ok ? "success" : "error"](result.ok ? "Сохранено" : result.error);
      if (result.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <label className="flex items-start justify-between gap-4">
        <span>
          <span className="text-sm font-medium">Письма об ответах и упоминаниях</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Приходят, когда вам отвечают, вас упоминают или пишут лично. Уведомления в самом форуме
            от этого не зависят.
          </span>
        </span>
        <Switch
          checked={draft.emailNotifications}
          onCheckedChange={(value) => setDraft({ ...draft, emailNotifications: value })}
        />
      </label>

      <label className="flex items-start justify-between gap-4">
        <span>
          <span className="text-sm font-medium">Сводка о пропущенном</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Одно письмо о том, что происходило, пока вас не было. Если ничего не происходило —
            письма не будет.
          </span>
        </span>
        <Switch
          checked={draft.digestEnabled}
          onCheckedChange={(value) => setDraft({ ...draft, digestEnabled: value })}
        />
      </label>

      {draft.digestEnabled ? (
        <Field label="Как часто" htmlFor="digest-frequency">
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
            <option value="daily">Раз в сутки</option>
            <option value="weekly">Раз в неделю</option>
          </Select>
        </Field>
      ) : null}

      <div className="flex justify-end">
        <Button onClick={save} disabled={pending}>
          {pending ? "Сохраняем…" : "Сохранить"}
        </Button>
      </div>
    </div>
  );
}
