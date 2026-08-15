"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateProfileAction } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { useServerError } from "@/components/server-error";

type Profile = {
  name: string;
  username: string;
  bio: string;
  website: string;
  location: string;
  signature: string;
  locale: "ru" | "en";
  timezone: string;
};

/** Time zones come from the runtime, not from a list baked into the code. */
function timezones(): string[] {
  const supported = Intl.supportedValuesOf?.("timeZone");
  return supported && supported.length > 0 ? supported : ["UTC", "Europe/Moscow"];
}

export function ProfileForm({ profile }: { profile: Profile }) {
  const t = useTranslations("settings");
  const serverError = useServerError();
  const common = useTranslations("common");
  const router = useRouter();
  const [draft, setDraft] = useState(profile);
  const [pending, startTransition] = useTransition();

  function set<K extends keyof Profile>(key: K, value: Profile[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function save() {
    startTransition(async () => {
      const result = await updateProfileAction({
        name: draft.name,
        bio: draft.bio,
        website: draft.website,
        location: draft.location,
        signature: draft.signature,
        locale: draft.locale,
        timezone: draft.timezone
      });

      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }

      toast.success(t("saved"));
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <Field label={t("username")} htmlFor="username" hint={t("usernameHint")}>
        <Input id="username" value={`@${draft.username}`} disabled readOnly />
      </Field>

      <Field label={t("displayName")} htmlFor="name" required>
        <Input
          id="name"
          maxLength={60}
          value={draft.name}
          onChange={(event) => set("name", event.target.value)}
        />
      </Field>

      <Field label={t("bio")} htmlFor="bio" hint={t("bioHint")}>
        <Textarea
          id="bio"
          maxLength={500}
          rows={3}
          value={draft.bio}
          onChange={(event) => set("bio", event.target.value)}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("website")} htmlFor="website" hint={t("websiteHint")}>
          <Input
            id="website"
            type="url"
            placeholder="https://"
            value={draft.website}
            onChange={(event) => set("website", event.target.value)}
          />
        </Field>

        <Field label={t("location")} htmlFor="location">
          <Input
            id="location"
            maxLength={80}
            value={draft.location}
            onChange={(event) => set("location", event.target.value)}
          />
        </Field>
      </div>

      <Field label={t("signature")} htmlFor="signature" hint={t("signatureHint")}>
        <Input
          id="signature"
          maxLength={200}
          value={draft.signature}
          onChange={(event) => set("signature", event.target.value)}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("locale")} htmlFor="locale">
          <Select
            id="locale"
            value={draft.locale}
            onChange={(event) => set("locale", event.target.value as "ru" | "en")}
          >
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </Select>
        </Field>

        <Field label={t("timezone")} htmlFor="timezone">
          <Select
            id="timezone"
            value={draft.timezone}
            onChange={(event) => set("timezone", event.target.value)}
          >
            {timezones().map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="flex justify-end">
        <Button onClick={save} disabled={pending || !draft.name.trim()}>
          {pending ? t("saving") : common("save")}
        </Button>
      </div>
    </div>
  );
}
