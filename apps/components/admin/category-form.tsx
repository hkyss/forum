"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/input";
import type { Role } from "@/lib/db/schema";

export type CategoryDraft = {
  name: string;
  slug: string;
  description: string;
  color: string;
  parentId: string | null;
  mode: "discussion" | "qa";
  view: "list" | "gallery";
  minRoleRead: Role;
  minRoleCreateTopic: Role;
  minRoleReply: Role;
  isArchived: boolean;
};

export const EMPTY_DRAFT: CategoryDraft = {
  name: "",
  slug: "",
  description: "",
  color: "#2563eb",
  parentId: null,
  mode: "discussion",
  view: "list",
  minRoleRead: "guest",
  minRoleCreateTopic: "member",
  minRoleReply: "member",
  isArchived: false
};

const ROLE_LABEL: Record<Role, string> = {
  guest: "Все, включая гостей",
  member: "Участники",
  moderator: "Модераторы",
  admin: "Только админы"
};

const ROLES: Role[] = ["guest", "member", "moderator", "admin"];

/**
 * Одна форма на создание и на правку. Роли выбираются тремя отдельными полями —
 * читать, заводить темы, отвечать: именно так устроена модель доступа (ADR 0003),
 * и прятать её за одним переключателем «приватная» значило бы врать о ней.
 */
export function CategoryForm({
  draft,
  onChange,
  parents,
  selfId,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel
}: {
  draft: CategoryDraft;
  onChange: (draft: CategoryDraft) => void;
  parents: { id: string; name: string }[];
  selfId?: string;
  submitLabel: string;
  pending: boolean;
  error: string | null;
  onSubmit: () => void;
  onCancel?: () => void;
}) {
  const [slugTouched, setSlugTouched] = useState(Boolean(draft.slug));

  function set<K extends keyof CategoryDraft>(key: K, value: CategoryDraft[K]) {
    onChange({ ...draft, [key]: value });
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label="Название" htmlFor="name">
        <Input
          id="name"
          value={draft.name}
          maxLength={80}
          onChange={(event) => {
            const name = event.target.value;
            // Пока адрес не трогали руками, он следует за названием.
            onChange({ ...draft, name, slug: slugTouched ? draft.slug : "" });
          }}
        />
      </Field>

      <Field
        label="Адрес"
        htmlFor="slug"
        hint={slugTouched ? "Латиница, цифры и дефис" : "Оставьте пустым — получится из названия"}
      >
        <Input
          id="slug"
          value={draft.slug}
          maxLength={50}
          placeholder="general"
          onChange={(event) => {
            setSlugTouched(true);
            set("slug", event.target.value);
          }}
        />
      </Field>

      <Field label="Описание" htmlFor="description">
        <Textarea
          id="description"
          rows={2}
          maxLength={300}
          value={draft.description}
          onChange={(event) => set("description", event.target.value)}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Родительская категория" htmlFor="parent" hint="Глубже двух уровней нельзя">
          <Select
            id="parent"
            value={draft.parentId ?? ""}
            onChange={(event) => set("parentId", event.target.value || null)}
          >
            <option value="">— верхний уровень —</option>
            {parents
              .filter((item) => item.id !== selfId)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </Select>
        </Field>

        <Field label="Цвет" htmlFor="color">
          <div className="flex gap-2">
            <input
              id="color"
              type="color"
              value={draft.color || "#2563eb"}
              onChange={(event) => set("color", event.target.value)}
              className="h-9 w-12 cursor-pointer rounded-md border border-input bg-background"
            />
            <Input
              value={draft.color}
              maxLength={7}
              placeholder="#2563eb"
              onChange={(event) => set("color", event.target.value)}
            />
          </div>
        </Field>
      </div>

      <Field
        label="Режим"
        htmlFor="mode"
        hint={
          draft.mode === "qa"
            ? "У темы появится отмеченное решение, а автор сможет его выбрать"
            : "Обычное обсуждение без решений"
        }
      >
        <Select
          id="mode"
          value={draft.mode}
          onChange={(event) => set("mode", event.target.value as CategoryDraft["mode"])}
        >
          <option value="discussion">Обсуждение</option>
          <option value="qa">Вопрос-ответ</option>
        </Select>
      </Field>

      <Field
        label="Вид"
        htmlFor="view"
        hint={
          draft.view === "gallery"
            ? "Темы показываются плитками с обложкой — первой картинкой первого сообщения"
            : "Темы показываются списком"
        }
      >
        <Select
          id="view"
          value={draft.view}
          onChange={(event) => set("view", event.target.value as CategoryDraft["view"])}
        >
          <option value="list">Список</option>
          <option value="gallery">Галерея</option>
        </Select>
      </Field>

      <fieldset className="space-y-3 rounded-md border border-border p-3">
        <legend className="px-1 text-sm font-medium">Кому что можно</legend>

        {(
          [
            ["minRoleRead", "Читать"],
            ["minRoleCreateTopic", "Заводить темы"],
            ["minRoleReply", "Отвечать"]
          ] as const
        ).map(([key, label]) => (
          <Field key={key} label={label} htmlFor={key}>
            <Select
              id={key}
              value={draft[key]}
              onChange={(event) => set(key, event.target.value as Role)}
            >
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABEL[role]}
                </option>
              ))}
            </Select>
          </Field>
        ))}

        <p className="text-xs text-muted-foreground">
          Тот, кому нельзя читать раздел, не может в нём ни завести тему, ни ответить.
        </p>
      </fieldset>

      <label className="flex items-start justify-between gap-4">
        <span>
          <span className="text-sm font-medium">В архиве</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Читать можно, писать нельзя. Так убирают раздел, не теряя обсуждений.
          </span>
        </span>
        <Switch checked={draft.isArchived} onCheckedChange={(value) => set("isArchived", value)} />
      </label>

      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button variant="ghost" onClick={onCancel} disabled={pending}>
            Отмена
          </Button>
        ) : null}
        <Button onClick={onSubmit} disabled={pending || draft.name.trim().length < 2}>
          {pending ? "Сохраняем…" : submitLabel}
        </Button>
      </div>
    </div>
  );
}
