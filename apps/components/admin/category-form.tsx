"use client";

import { useTranslations } from "next-intl";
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

const ROLES: Role[] = ["guest", "member", "moderator", "admin"];

/**
 * One form for both creating and editing. Roles are picked in three separate fields — read,
 * start topics, reply: that is exactly how the access model works (ADR 0003), and hiding it
 * behind a single "private" switch would be lying about it.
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
  const t = useTranslations("categoryForm");
  const cat = useTranslations("category");
  const common = useTranslations("common");
  const [slugTouched, setSlugTouched] = useState(Boolean(draft.slug));

  function set<K extends keyof CategoryDraft>(key: K, value: CategoryDraft[K]) {
    onChange({ ...draft, [key]: value });
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label={t("name")} htmlFor="name" required>
        <Input
          id="name"
          value={draft.name}
          maxLength={80}
          onChange={(event) => {
            const name = event.target.value;
            // Until the address is touched by hand it follows the name.
            onChange({ ...draft, name, slug: slugTouched ? draft.slug : "" });
          }}
        />
      </Field>

      <Field
        label={t("slug")}
        htmlFor="slug"
        hint={slugTouched ? t("slugHint") : t("slugHintEmpty")}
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

      <Field label={t("description")} htmlFor="description">
        <Textarea
          id="description"
          rows={2}
          maxLength={300}
          value={draft.description}
          onChange={(event) => set("description", event.target.value)}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("parent")} htmlFor="parent" hint={t("parentHint")}>
          <Select
            id="parent"
            value={draft.parentId ?? ""}
            onChange={(event) => set("parentId", event.target.value || null)}
          >
            <option value="">{t("topLevel")}</option>
            {parents
              .filter((item) => item.id !== selfId)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </Select>
        </Field>

        <Field label={t("color")} htmlFor="color">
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
        label={t("mode")}
        htmlFor="mode"
        hint={draft.mode === "qa" ? t("modeQaHint") : t("modeDiscussionHint")}
      >
        <Select
          id="mode"
          value={draft.mode}
          onChange={(event) => set("mode", event.target.value as CategoryDraft["mode"])}
        >
          <option value="discussion">{cat("modeDiscussion")}</option>
          <option value="qa">{cat("modeQa")}</option>
        </Select>
      </Field>

      <Field
        label={t("view")}
        htmlFor="view"
        hint={draft.view === "gallery" ? t("viewGalleryHint") : t("viewListHint")}
      >
        <Select
          id="view"
          value={draft.view}
          onChange={(event) => set("view", event.target.value as CategoryDraft["view"])}
        >
          <option value="list">{cat("viewList")}</option>
          <option value="gallery">{cat("viewGallery")}</option>
        </Select>
      </Field>

      <fieldset className="space-y-3 rounded-md border border-border p-3">
        <legend className="px-1 text-sm font-medium">{t("whoMayWhat")}</legend>

        {(
          [
            ["minRoleRead", t("mayRead")],
            ["minRoleCreateTopic", t("mayStartTopics")],
            ["minRoleReply", t("mayReply")]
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
                  {t(`minRoles.${role}`)}
                </option>
              ))}
            </Select>
          </Field>
        ))}

        <p className="text-xs text-muted-foreground">{t("accessNote")}</p>
      </fieldset>

      <label className="flex items-start justify-between gap-4">
        <span>
          <span className="text-sm font-medium">{cat("archived")}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{t("archivedHint")}</span>
        </span>
        <Switch checked={draft.isArchived} onCheckedChange={(value) => set("isArchived", value)} />
      </label>

      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button variant="ghost" onClick={onCancel} disabled={pending}>
            {common("cancel")}
          </Button>
        ) : null}
        <Button onClick={onSubmit} disabled={pending || draft.name.trim().length < 2}>
          {pending ? t("saving") : submitLabel}
        </Button>
      </div>
    </div>
  );
}
