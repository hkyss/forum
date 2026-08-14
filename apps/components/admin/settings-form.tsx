"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateSettingsAction } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/card";
import { Field, Input, Select, Switch } from "@/components/ui/input";
import type { Settings } from "@/lib/settings";

const REGISTRATION_LABEL: Record<Settings["registrationMode"], string> = {
  open: "Открытая — регистрируется кто угодно",
  invite: "По приглашениям — нужен код",
  approval: "С одобрением — заявку смотрит админ",
  closed: "Закрыта — новых участников нет"
};

export function AdminSettingsForm({ settings }: { settings: Settings }) {
  const [draft, setDraft] = useState(settings);
  const [pending, startTransition] = useTransition();

  function set<K extends keyof Settings>(key: K, value: Settings[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function save() {
    startTransition(async () => {
      const result = await updateSettingsAction(draft);
      toast[result.ok ? "success" : "error"](result.ok ? "Настройки сохранены" : result.error);
    });
  }

  return (
    <div className="space-y-5">
      <Field label="Название форума" htmlFor="forumName">
        <Input
          id="forumName"
          value={draft.forumName}
          onChange={(event) => set("forumName", event.target.value)}
        />
      </Field>

      <Field label="Описание" htmlFor="forumDescription">
        <Input
          id="forumDescription"
          value={draft.forumDescription}
          onChange={(event) => set("forumDescription", event.target.value)}
        />
      </Field>

      <Field label="Язык по умолчанию" htmlFor="defaultLocale">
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

      <Separator />

      <Field label="Режим регистрации" htmlFor="registrationMode">
        <Select
          id="registrationMode"
          value={draft.registrationMode}
          onChange={(event) =>
            set("registrationMode", event.target.value as Settings["registrationMode"])
          }
        >
          {Object.entries(REGISTRATION_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </Field>

      <Toggle
        label="Форум виден только участникам"
        hint="Гости не увидят ни категорий, ни тем — только страницу входа."
        checked={draft.membersOnly}
        onChange={(value) => set("membersOnly", value)}
      />

      <Toggle
        label="Требовать подтверждение почты"
        hint="Без подтверждения участник может читать, но не писать."
        checked={draft.requireEmailVerification}
        onChange={(value) => set("requireEmailVerification", value)}
      />

      <Separator />

      <Toggle
        label="Премодерация первого сообщения"
        hint="Первые сообщения новичка попадают в очередь разбора, а не в ленту."
        checked={draft.premoderateFirstPost}
        onChange={(value) => set("premoderateFirstPost", value)}
      />

      <Toggle
        label="Запретить ссылки новичкам"
        hint="Самый дешёвый барьер против спам-ботов."
        checked={draft.blockLinksForNewMembers}
        onChange={(value) => set("blockLinksForNewMembers", value)}
      />

      <Field
        label="Сообщений от одного участника в час"
        htmlFor="postsPerHour"
        hint="Превышение блокирует публикацию до конца часа."
      >
        <Input
          id="postsPerHour"
          type="number"
          min={1}
          value={draft.postsPerHour}
          onChange={(event) => set("postsPerHour", Number(event.target.value))}
        />
      </Field>

      <Field label="Постов до снятия с премодерации" htmlFor="trustedAfterPosts">
        <Input
          id="trustedAfterPosts"
          type="number"
          min={0}
          value={draft.trustedAfterPosts}
          onChange={(event) => set("trustedAfterPosts", Number(event.target.value))}
        />
      </Field>

      <Separator />

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Очков за реакцию" htmlFor="reputationPerReaction">
          <Input
            id="reputationPerReaction"
            type="number"
            value={draft.reputationPerReaction}
            onChange={(event) => set("reputationPerReaction", Number(event.target.value))}
          />
        </Field>
        <Field label="За решение" htmlFor="reputationPerSolution">
          <Input
            id="reputationPerSolution"
            type="number"
            value={draft.reputationPerSolution}
            onChange={(event) => set("reputationPerSolution", Number(event.target.value))}
          />
        </Field>
        <Field label="За тему" htmlFor="reputationPerTopic">
          <Input
            id="reputationPerTopic"
            type="number"
            value={draft.reputationPerTopic}
            onChange={(event) => set("reputationPerTopic", Number(event.target.value))}
          />
        </Field>
      </div>

      <div className="flex justify-end">
        <Button onClick={save} disabled={pending}>
          {pending ? "Сохраняем…" : "Сохранить"}
        </Button>
      </div>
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
