"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { createTopicAction } from "@/app/actions/forum";
import { topicHintsAction } from "@/app/actions/semantic";
import { MarkdownEditor } from "@/components/forum/markdown-editor";
import { EMPTY_POLL, PollEditor, type PollFormState } from "@/components/forum/poll-editor";
import { Button } from "@/components/ui/button";
import { Alert, Badge, Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import type { TopicHints } from "@/lib/embeddings/queries";
import { useServerError } from "@/components/server-error";

type CategoryOption = { id: string; slug: string; name: string; mode: "discussion" | "qa" };

const NO_HINTS: TopicHints = { duplicates: [], tags: [] };

/** Long enough that the pause reads as a pause in typing, short enough to feel like an answer. */
const HINT_DELAY_MS = 700;

export function NewTopicForm({
  categories,
  preselected
}: {
  categories: CategoryOption[];
  preselected?: string;
}) {
  const t = useTranslations("newTopic");
  const serverError = useServerError();
  const forum = useTranslations("forum");
  const common = useTranslations("common");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [categorySlug, setCategorySlug] = useState(
    categories.find((option) => option.slug === preselected)?.slug ?? categories[0]?.slug ?? ""
  );
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [poll, setPoll] = useState<PollFormState>(EMPTY_POLL);
  const [error, setError] = useState<string | null>(null);
  const [hints, setHints] = useState<TopicHints>(NO_HINTS);

  const category = categories.find((option) => option.slug === categorySlug);
  const mode = category?.mode ?? "discussion";
  const categoryId = category?.id;

  /**
   * What the forum already has on this subject, asked for while the title settles. Only the
   * title and the category go into the request: the body is what an author is still writing,
   * and re-embedding on every sentence would turn a hint into a background job.
   *
   * A stale answer is dropped rather than shown — the request that returns last is not
   * necessarily the one for the words currently in the field.
   */
  useEffect(() => {
    const trimmed = title.trim();
    if (trimmed.length < 8) {
      setHints(NO_HINTS);
      return;
    }

    let current = true;
    const timer = setTimeout(() => {
      void topicHintsAction({ title: trimmed, categoryId }).then((result) => {
        if (current) setHints(result);
      });
    }, HINT_DELAY_MS);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [title, categoryId]);

  const chosenTags = tags
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  const suggestedTags = hints.tags.filter((suggestion) => !chosenTags.includes(suggestion.slug));

  function addTag(slug: string) {
    setTags((current) => (current.trim() ? `${current.replace(/,\s*$/, "")}, ${slug}` : slug));
  }

  function submit() {
    setError(null);

    startTransition(async () => {
      const result = await createTopicAction({
        categorySlug,
        title: title.trim(),
        body,
        tagSlugs: tags
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
        poll: poll.enabled
          ? {
              question: poll.question,
              options: poll.options,
              maxChoices: poll.maxChoices,
              isAnonymous: poll.isAnonymous,
              daysOpen: poll.daysOpen || null
            }
          : undefined
      });

      if (!result.ok) {
        setError(serverError(result.error));
        toast.error(serverError(result.error));
        return;
      }

      toast.success(t("created"));
      router.push(result.redirectTo ?? "/");
      router.refresh();
    });
  }

  return (
    <Card className="space-y-4 p-4">
      <Field label={t("category")} htmlFor="category">
        <Select
          id="category"
          value={categorySlug}
          onChange={(event) => setCategorySlug(event.target.value)}
        >
          {categories.map((option) => (
            <option key={option.slug} value={option.slug}>
              {option.name}
              {option.mode === "qa" ? ` — ${t("qaSuffix")}` : ""}
            </option>
          ))}
        </Select>
      </Field>

      <Field
        label={mode === "qa" ? t("question") : t("title")}
        htmlFor="title"
        hint={mode === "qa" ? t("questionHint") : undefined}
        required
      >
        <Input
          id="title"
          value={title}
          maxLength={180}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={forum("titlePlaceholder")}
        />
      </Field>

      {/* Offered, never enforced: the author sees what looks like the same conversation and
          decides for themselves whether theirs is a different one. */}
      {hints.duplicates.length ? (
        <Alert tone="warning">
          <p>{t("maybeDuplicate")}</p>
          <ul className="mt-2 space-y-1">
            {hints.duplicates.map((duplicate) => (
              <li key={duplicate.id}>
                <Link
                  href={`/t/${duplicate.slug}`}
                  target="_blank"
                  className="font-serif underline underline-offset-4"
                >
                  {duplicate.title}
                </Link>
                <span className="text-muted-foreground"> · {duplicate.categoryName}</span>
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <Field label={t("body")} htmlFor="body" error={error ?? undefined} required>
        <MarkdownEditor
          id="body"
          value={body}
          onChange={setBody}
          minRows={10}
          placeholder={t("bodyPlaceholder")}
        />
      </Field>

      <Field label={t("tags")} htmlFor="tags" hint={t("tagsHint")}>
        <Input
          id="tags"
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          placeholder={t("tagsPlaceholder")}
        />
      </Field>

      {suggestedTags.length ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{t("suggestedTags")}</span>
          {suggestedTags.map((suggestion) => (
            <button key={suggestion.slug} type="button" onClick={() => addTag(suggestion.slug)}>
              <Badge tone="outline">+ {suggestion.name}</Badge>
            </button>
          ))}
        </div>
      ) : null}

      <PollEditor value={poll} onChange={setPoll} />

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.back()} disabled={pending}>
          {common("cancel")}
        </Button>
        <Button onClick={submit} disabled={pending || title.trim().length < 3 || !body.trim()}>
          {pending ? forum("publishing") : forum("publish")}
        </Button>
      </div>
    </Card>
  );
}
