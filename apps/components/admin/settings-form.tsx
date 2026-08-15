"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateSettingsAction } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { FormActions, FormSection } from "@/components/ui/form-layout";
import { Field, Input, Select, Switch } from "@/components/ui/input";
import type { Settings } from "@/lib/settings";
import { useServerError } from "@/components/server-error";

/** Registration modes, in the order an admin meets them. Wording is in the catalogue. */
const REGISTRATION_MODES: Settings["registrationMode"][] = ["open", "invite", "approval", "closed"];

export function AdminSettingsForm({ settings }: { settings: Settings }) {
  const t = useTranslations("adminSettings");
  const serverError = useServerError();
  const common = useTranslations("common");
  const inviteSettings = useTranslations("invites.settings");
  const [draft, setDraft] = useState(settings);
  const [pending, startTransition] = useTransition();

  function set<K extends keyof Settings>(key: K, value: Settings[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function save() {
    startTransition(async () => {
      const result = await updateSettingsAction(draft);
      toast[result.ok ? "success" : "error"](result.ok ? t("saved") : serverError(result.error));
    });
  }

  return (
    <div>
      <FormSection title={t("sections.identity")} description={t("sections.identityHint")}>
        <Field label={t("forumName")} htmlFor="forumName" required>
          <Input
            id="forumName"
            value={draft.forumName}
            onChange={(event) => set("forumName", event.target.value)}
          />
        </Field>

        <Field label={t("description")} htmlFor="forumDescription">
          <Input
            id="forumDescription"
            value={draft.forumDescription}
            onChange={(event) => set("forumDescription", event.target.value)}
          />
        </Field>

        <Field label={t("defaultLocale")} htmlFor="defaultLocale">
          <Select
            id="defaultLocale"
            value={draft.defaultLocale}
            onChange={(event) =>
              set("defaultLocale", event.target.value as Settings["defaultLocale"])
            }
          >
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </Select>
        </Field>
      </FormSection>

      <FormSection title={t("sections.doors")} description={t("sections.doorsHint")}>
        <Field label={t("registrationMode")} htmlFor="registrationMode">
          <Select
            id="registrationMode"
            value={draft.registrationMode}
            onChange={(event) =>
              set("registrationMode", event.target.value as Settings["registrationMode"])
            }
          >
            {REGISTRATION_MODES.map((value) => (
              <option key={value} value={value}>
                {t(`modes.${value}`)}
              </option>
            ))}
          </Select>
        </Field>

        <Toggle
          label={t("membersOnly")}
          hint={t("membersOnlyHint")}
          checked={draft.membersOnly}
          onChange={(value) => set("membersOnly", value)}
        />

        <Toggle
          label={t("requireVerified")}
          hint={t("requireVerifiedHint")}
          checked={draft.requireEmailVerification}
          onChange={(value) => set("requireEmailVerification", value)}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={inviteSettings("quota")}
            htmlFor="memberInviteQuota"
            hint={inviteSettings("quotaHint")}
          >
            <Input
              id="memberInviteQuota"
              type="number"
              min={0}
              value={draft.memberInviteQuota}
              onChange={(event) => set("memberInviteQuota", Number(event.target.value))}
            />
          </Field>

          <Field
            label={inviteSettings("expiry")}
            htmlFor="inviteExpiryDays"
            hint={inviteSettings("expiryHint")}
          >
            <Input
              id="inviteExpiryDays"
              type="number"
              min={1}
              max={365}
              value={draft.inviteExpiryDays}
              onChange={(event) => set("inviteExpiryDays", Number(event.target.value))}
            />
          </Field>
        </div>
      </FormSection>

      <FormSection title={t("sections.newcomers")} description={t("sections.newcomersHint")}>
        <Toggle
          label={t("premoderation")}
          hint={t("premoderationHint")}
          checked={draft.premoderateFirstPost}
          onChange={(value) => set("premoderateFirstPost", value)}
        />

        <Toggle
          label={t("noLinksForNew")}
          hint={t("noLinksForNewHint")}
          checked={draft.blockLinksForNewMembers}
          onChange={(value) => set("blockLinksForNewMembers", value)}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("postsPerHour")} htmlFor="postsPerHour" hint={t("postsPerHourHint")}>
            <Input
              id="postsPerHour"
              type="number"
              min={1}
              value={draft.postsPerHour}
              onChange={(event) => set("postsPerHour", Number(event.target.value))}
            />
          </Field>

          <Field label={t("trustedAfterPosts")} htmlFor="trustedAfterPosts">
            <Input
              id="trustedAfterPosts"
              type="number"
              min={0}
              value={draft.trustedAfterPosts}
              onChange={(event) => set("trustedAfterPosts", Number(event.target.value))}
            />
          </Field>
        </div>
      </FormSection>

      <FormSection title={t("sections.reputation")} description={t("sections.reputationHint")}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("repPerReaction")} htmlFor="reputationPerReaction">
            <Input
              id="reputationPerReaction"
              type="number"
              value={draft.reputationPerReaction}
              onChange={(event) => set("reputationPerReaction", Number(event.target.value))}
            />
          </Field>
          <Field label={t("repPerSolution")} htmlFor="reputationPerSolution">
            <Input
              id="reputationPerSolution"
              type="number"
              value={draft.reputationPerSolution}
              onChange={(event) => set("reputationPerSolution", Number(event.target.value))}
            />
          </Field>
          <Field label={t("repPerTopic")} htmlFor="reputationPerTopic">
            <Input
              id="reputationPerTopic"
              type="number"
              value={draft.reputationPerTopic}
              onChange={(event) => set("reputationPerTopic", Number(event.target.value))}
            />
          </Field>
        </div>
      </FormSection>

      <FormActions>
        <Button onClick={save} disabled={pending}>
          {pending ? t("saving") : common("save")}
        </Button>
      </FormActions>
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-4">
      <span>
        <span className="text-sm font-medium">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}
