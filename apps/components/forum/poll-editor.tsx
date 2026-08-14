"use client";

import { BarChart3, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Switch } from "@/components/ui/input";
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
 * Опрос прикрепляется к теме при создании и живёт вместе с ней. Добавить его к
 * уже существующей теме нельзя — это осознанное ограничение, а не недоделка:
 * иначе голосование появлялось бы посреди обсуждения, часть которого его не
 * видела.
 */
export function PollEditor({
  value,
  onChange
}: {
  value: PollFormState;
  onChange: (value: PollFormState) => void;
}) {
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
          <BarChart3 className="size-4" /> Добавить опрос
        </span>
        <Switch checked={value.enabled} onCheckedChange={(next) => set("enabled", next)} />
      </label>

      {value.enabled ? (
        <div className="mt-4 space-y-4">
          <Field label="Вопрос" htmlFor="poll-question">
            <Input
              id="poll-question"
              maxLength={300}
              value={value.question}
              placeholder="О чём спрашиваем?"
              onChange={(event) => set("question", event.target.value)}
            />
          </Field>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Варианты</legend>

            {value.options.map((option, index) => (
              <div key={index} className="flex gap-2">
                <Input
                  value={option}
                  maxLength={100}
                  placeholder={`Вариант ${index + 1}`}
                  aria-label={`Вариант ${index + 1}`}
                  onChange={(event) => setOption(index, event.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Убрать вариант ${index + 1}`}
                  disabled={value.options.length <= 2}
                  onClick={() => removeOption(index)}
                >
                  <X />
                </Button>
              </div>
            ))}

            {value.options.length < MAX_POLL_OPTIONS ? (
              <Button type="button" variant="outline" size="sm" onClick={addOption}>
                <Plus /> Ещё вариант
              </Button>
            ) : null}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Сколько можно выбрать" htmlFor="poll-max">
              <Select
                id="poll-max"
                value={String(value.maxChoices)}
                onChange={(event) => set("maxChoices", Number(event.target.value))}
              >
                {Array.from({ length: Math.max(1, value.options.length) }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {index === 0 ? "один вариант" : `до ${index + 1}`}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Закрыть через" htmlFor="poll-days">
              <Select
                id="poll-days"
                value={String(value.daysOpen)}
                onChange={(event) => set("daysOpen", Number(event.target.value))}
              >
                <option value="0">не закрывать</option>
                <option value="1">сутки</option>
                <option value="3">три дня</option>
                <option value="7">неделю</option>
                <option value="30">месяц</option>
              </Select>
            </Field>
          </div>

          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="text-sm font-medium">Анонимно</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Числа видны всегда; анонимность скрывает, кто за что проголосовал.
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
