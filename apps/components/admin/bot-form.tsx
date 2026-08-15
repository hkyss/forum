"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import {
  ACTIONS_FOR_TRIGGER,
  ACTION_SHAPE,
  BOT_TRIGGERS,
  CONDITION_SHAPE,
  conditionsForTrigger,
  messageKey,
  type BotActionKind,
  type BotConditionKind,
  type BotTrigger
} from "@/lib/bots/labels";

const MODES = ["off", "observing", "active"] as const;
const ROLES = ["member", "moderator", "admin"] as const;
const REASONS = ["spam", "abuse", "off_topic", "illegal", "other"] as const;

export type ConditionDraft = {
  kind: BotConditionKind;
  numberValue: number | null;
  flagValue: boolean | null;
  textValues: string[];
  categoryIds: string[];
  tagIds: string[];
};

export type ActionDraft = {
  kind: BotActionKind;
  reason: (typeof REASONS)[number] | null;
  targetCategoryId: string | null;
  note: string | null;
};

export type BotFormDraft = {
  name: string;
  explanation: string;
  trigger: BotTrigger;
  mode: (typeof MODES)[number];
  conditions: ConditionDraft[];
  actions: ActionDraft[];
};

export const EMPTY_BOT: BotFormDraft = {
  name: "",
  explanation: "",
  trigger: "post_saving",
  // A new bot starts out watching: it is meant to be read before it is trusted.
  mode: "observing",
  conditions: [],
  actions: []
};

export function emptyCondition(kind: BotConditionKind): ConditionDraft {
  return {
    kind,
    numberValue: CONDITION_SHAPE[kind] === "number" ? 0 : null,
    flagValue: CONDITION_SHAPE[kind] === "flag" ? true : null,
    textValues: [],
    categoryIds: [],
    tagIds: []
  };
}

/**
 * The builder. Every choice it offers comes from the vocabulary in lib/bots/labels, so a
 * condition the chosen trigger cannot answer is not merely refused on save — it is never
 * offered. A bot that looks configured and can never fire is the failure worth designing out.
 */
export function BotForm({
  draft,
  onChange,
  categories,
  tags
}: {
  draft: BotFormDraft;
  onChange: (next: BotFormDraft) => void;
  categories: { id: string; name: string }[];
  tags: { id: string; name: string }[];
}) {
  const t = useTranslations("bots");
  const available = conditionsForTrigger(draft.trigger);
  const actions = ACTIONS_FOR_TRIGGER[draft.trigger];
  const refuses = draft.actions.some((action) => action.kind === "verdict.refuse");

  /** Changing the trigger drops whatever the new one cannot answer or cannot do. */
  function setTrigger(trigger: BotTrigger) {
    onChange({
      ...draft,
      trigger,
      conditions: draft.conditions.filter((condition) =>
        conditionsForTrigger(trigger).includes(condition.kind)
      ),
      actions: draft.actions.filter((action) => ACTIONS_FOR_TRIGGER[trigger].includes(action.kind))
    });
  }

  function patchCondition(index: number, patch: Partial<ConditionDraft>) {
    const next = draft.conditions.map((condition, at) =>
      at === index ? { ...condition, ...patch } : condition
    );
    onChange({ ...draft, conditions: next });
  }

  function patchAction(index: number, patch: Partial<ActionDraft>) {
    const next = draft.actions.map((action, at) =>
      at === index ? { ...action, ...patch } : action
    );
    onChange({ ...draft, actions: next });
  }

  return (
    <div className="space-y-5">
      <Field label={t("name")} hint={t("nameHint")} required>
        <Input
          value={draft.name}
          maxLength={80}
          onChange={(event) => onChange({ ...draft, name: event.target.value })}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("trigger")} hint={t(`triggerHint.${draft.trigger}`)}>
          <Select
            value={draft.trigger}
            onChange={(event) => setTrigger(event.target.value as BotTrigger)}
          >
            {BOT_TRIGGERS.map((trigger) => (
              <option key={trigger} value={trigger}>
                {t(`triggers.${trigger}`)}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t("mode")} hint={t(`modeHint.${draft.mode}`)}>
          <Select
            value={draft.mode}
            onChange={(event) =>
              onChange({ ...draft, mode: event.target.value as BotFormDraft["mode"] })
            }
          >
            {MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(`modes.${mode}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {refuses ? (
        <Field label={t("explanation")} hint={t("explanationHint")}>
          <Textarea
            value={draft.explanation}
            maxLength={500}
            onChange={(event) => onChange({ ...draft, explanation: event.target.value })}
          />
        </Field>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-medium">{t("conditions")}</h2>
        <p className="text-xs text-muted-foreground">{t("conditionsHint")}</p>

        <div className="space-y-2">
          {draft.conditions.map((condition, index) => (
            <div
              key={`${condition.kind}-${index}`}
              className="flex flex-wrap items-start gap-2 rounded-md border border-border p-3"
            >
              <Select
                className="w-full sm:w-64"
                value={condition.kind}
                onChange={(event) =>
                  patchCondition(index, emptyCondition(event.target.value as BotConditionKind))
                }
              >
                {available.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`conditionKinds.${messageKey(kind)}`)}
                  </option>
                ))}
              </Select>

              <div className="min-w-0 flex-1">
                <ConditionValue
                  condition={condition}
                  categories={categories}
                  tags={tags}
                  onChange={(patch) => patchCondition(index, patch)}
                />
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("removeCondition")}
                onClick={() =>
                  onChange({
                    ...draft,
                    conditions: draft.conditions.filter((_, at) => at !== index)
                  })
                }
              >
                <X className="size-4" />
              </Button>
            </div>
          ))}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange({ ...draft, conditions: [...draft.conditions, emptyCondition(available[0])] })
          }
        >
          <Plus className="size-4" /> {t("addCondition")}
        </Button>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium">{t("actions")}</h2>
        <p className="text-xs text-muted-foreground">{t("actionsHint")}</p>

        <div className="space-y-2">
          {draft.actions.map((action, index) => (
            <div
              key={`${action.kind}-${index}`}
              className="flex flex-wrap items-start gap-2 rounded-md border border-border p-3"
            >
              <Select
                className="w-full sm:w-64"
                value={action.kind}
                onChange={(event) =>
                  patchAction(index, {
                    kind: event.target.value as BotActionKind,
                    reason: null,
                    targetCategoryId: null,
                    note: null
                  })
                }
              >
                {actions.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`actionKinds.${messageKey(kind)}`)}
                  </option>
                ))}
              </Select>

              <div className="min-w-0 flex-1 space-y-2">
                {ACTION_SHAPE[action.kind] === "category" ? (
                  <Select
                    value={action.targetCategoryId ?? ""}
                    onChange={(event) =>
                      patchAction(index, { targetCategoryId: event.target.value || null })
                    }
                  >
                    <option value="">{t("chooseCategory")}</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>
                ) : null}

                {ACTION_SHAPE[action.kind] === "report" ? (
                  <>
                    <Select
                      value={action.reason ?? "other"}
                      onChange={(event) =>
                        patchAction(index, {
                          reason: event.target.value as ActionDraft["reason"]
                        })
                      }
                    >
                      {REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {t(`reasons.${reason}`)}
                        </option>
                      ))}
                    </Select>
                    <Input
                      value={action.note ?? ""}
                      maxLength={300}
                      placeholder={t("notePlaceholder")}
                      onChange={(event) => patchAction(index, { note: event.target.value })}
                    />
                  </>
                ) : null}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("removeAction")}
                onClick={() =>
                  onChange({ ...draft, actions: draft.actions.filter((_, at) => at !== index) })
                }
              >
                <X className="size-4" />
              </Button>
            </div>
          ))}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange({
              ...draft,
              actions: [
                ...draft.actions,
                { kind: actions[0], reason: null, targetCategoryId: null, note: null }
              ]
            })
          }
        >
          <Plus className="size-4" /> {t("addAction")}
        </Button>
      </section>
    </div>
  );
}

function ConditionValue({
  condition,
  categories,
  tags,
  onChange
}: {
  condition: ConditionDraft;
  categories: { id: string; name: string }[];
  tags: { id: string; name: string }[];
  onChange: (patch: Partial<ConditionDraft>) => void;
}) {
  const t = useTranslations("bots");

  switch (CONDITION_SHAPE[condition.kind]) {
    case "number":
      return (
        <Input
          type="number"
          min={0}
          value={condition.numberValue ?? 0}
          onChange={(event) => onChange({ numberValue: Number(event.target.value) })}
        />
      );

    case "flag":
      return (
        <Select
          value={condition.flagValue ? "yes" : "no"}
          onChange={(event) => onChange({ flagValue: event.target.value === "yes" })}
        >
          <option value="yes">{t("yes")}</option>
          <option value="no">{t("no")}</option>
        </Select>
      );

    case "words":
      return (
        <Input
          value={condition.textValues.join(", ")}
          placeholder={t("wordsPlaceholder")}
          onChange={(event) =>
            onChange({
              textValues: event.target.value
                .split(",")
                .map((word) => word.trim())
                .filter(Boolean)
            })
          }
        />
      );

    case "pattern":
      return (
        <Input
          value={condition.textValues[0] ?? ""}
          placeholder={t("patternPlaceholder")}
          onChange={(event) => onChange({ textValues: [event.target.value] })}
        />
      );

    case "roles":
      return (
        <Picker
          options={ROLES.map((role) => ({ id: role, name: t(`roles.${role}`) }))}
          selected={condition.textValues}
          onChange={(textValues) => onChange({ textValues })}
        />
      );

    case "reasons":
      return (
        <Picker
          options={REASONS.map((reason) => ({ id: reason, name: t(`reasons.${reason}`) }))}
          selected={condition.textValues}
          onChange={(textValues) => onChange({ textValues })}
        />
      );

    case "categories":
      return (
        <Picker
          options={categories}
          selected={condition.categoryIds}
          onChange={(categoryIds) => onChange({ categoryIds })}
        />
      );

    case "tags":
      return (
        <Picker
          options={tags}
          selected={condition.tagIds}
          onChange={(tagIds) => onChange({ tagIds })}
        />
      );
  }
}

/** A set, not an order: "is one of" reads the same however the boxes were ticked. */
function Picker({
  options,
  selected,
  onChange
}: {
  options: { id: string; name: string }[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const on = selected.includes(option.id);
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={on}
            onClick={() =>
              onChange(on ? selected.filter((id) => id !== option.id) : [...selected, option.id])
            }
            className={
              on
                ? "rounded-md border border-primary bg-primary/10 px-2 py-1 text-xs text-foreground"
                : "rounded-md border border-border px-2 py-1 text-xs text-muted-foreground"
            }
          >
            {option.name}
          </button>
        );
      })}
    </div>
  );
}
