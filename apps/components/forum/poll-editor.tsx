"use client";

import { BarChart3, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input, RequiredMark, Select, Switch } from "@/components/ui/input";
import { MAX_POLL_OPTIONS } from "@/lib/forum/poll-limits";

export type PollFormState = {
  enabled: boolean;
  question: string;
  options: string[];
  maxChoices: number;
  isAnonymous: boolean;
  daysOpen: number;
};

export const EMPTY_POLL: PollFormState = {
  enabled: false,
  question: "",
  options: ["", ""],
  maxChoices: 1,
  isAnonymous: false,
  daysOpen: 0
};

/**
 * A poll is attached to a topic when the topic is created and lives with it. It cannot be
 * added to an existing topic — a deliberate limit, not an omission: otherwise a vote would
 * appear in the middle of a discussion that half the participants never saw.
 */
export function PollEditor({
  value,
  onChange
}: {
  value: PollFormState;
  onChange: (value: PollFormState) => void;
}) {
  const t = useTranslations("poll");

  function set<K extends keyof PollFormState>(key: K, next: PollFormState[K]) {
    onChange({ ...value, [key]: next });
  }

  function setOption(index: number, text: string) {
    const options = [...value.options];
    options[index] = text;
    onChange({ ...value, options });
  }

  function addOption() {
    if (value.options.length >= MAX_POLL_OPTIONS) return;
    onChange({ ...value, options: [...value.options, ""] });
  }

  function removeOption(index: number) {
    if (value.options.length <= 2) return;
    const options = value.options.filter((_, position) => position !== index);
    onChange({
      ...value,
      options,
      maxChoices: Math.min(value.maxChoices, options.length)
    });
  }

  return (
    <div className="rounded-md border border-border p-3">
      <label className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-2 text-sm font-medium">
          <BarChart3 className="size-4" /> {t("add")}
        </span>
        <Switch checked={value.enabled} onCheckedChange={(next) => set("enabled", next)} />
      </label>

      {value.enabled ? (
        <div className="mt-4 space-y-4">
          <Field label={t("question")} htmlFor="poll-question" required>
            <Input
              id="poll-question"
              maxLength={300}
              value={value.question}
              placeholder={t("questionPlaceholder")}
              onChange={(event) => set("question", event.target.value)}
            />
          </Field>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              {t("options")}
              <RequiredMark />
            </legend>

            {value.options.map((option, index) => (
              <div key={index} className="flex gap-2">
                <Input
                  value={option}
                  maxLength={100}
                  placeholder={t("option", { index: index + 1 })}
                  aria-label={t("option", { index: index + 1 })}
                  onChange={(event) => setOption(index, event.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("removeOption", { index: index + 1 })}
                  disabled={value.options.length <= 2}
                  onClick={() => removeOption(index)}
                >
                  <X />
                </Button>
              </div>
            ))}

            {value.options.length < MAX_POLL_OPTIONS ? (
              <Button type="button" variant="outline" size="sm" onClick={addOption}>
                <Plus /> {t("addOption")}
              </Button>
            ) : null}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("howMany")} htmlFor="poll-max">
              <Select
                id="poll-max"
                value={String(value.maxChoices)}
                onChange={(event) => set("maxChoices", Number(event.target.value))}
              >
                {Array.from({ length: Math.max(1, value.options.length) }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {index === 0 ? t("oneChoice") : t("upTo", { count: index + 1 })}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={t("closeAfter")} htmlFor="poll-days">
              <Select
                id="poll-days"
                value={String(value.daysOpen)}
                onChange={(event) => set("daysOpen", Number(event.target.value))}
              >
                <option value="0">{t("never")}</option>
                <option value="1">{t("oneDay")}</option>
                <option value="3">{t("threeDays")}</option>
                <option value="7">{t("oneWeek")}</option>
                <option value="30">{t("oneMonth")}</option>
              </Select>
            </Field>
          </div>

          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="text-sm font-medium">{t("anonymousLabel")}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {t("anonymousHint")}
              </span>
            </span>
            <Switch
              checked={value.isAnonymous}
              onCheckedChange={(next) => set("isAnonymous", next)}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}
