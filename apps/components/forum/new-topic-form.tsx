"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createTopicAction } from "@/app/actions/forum";
import { MarkdownEditor } from "@/components/forum/markdown-editor";
import { EMPTY_POLL, PollEditor, type PollFormState } from "@/components/forum/poll-editor";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";

type CategoryOption = { slug: string; name: string; mode: "discussion" | "qa" };

export function NewTopicForm({
  categories,
  preselected
}: {
  categories: CategoryOption[];
  preselected?: string;
}) {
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

  const mode = categories.find((option) => option.slug === categorySlug)?.mode ?? "discussion";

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
        setError(result.error);
        toast.error(result.error);
        return;
      }

      toast.success("Тема создана");
      router.push(result.redirectTo ?? "/");
      router.refresh();
    });
  }

  return (
    <Card className="space-y-4 p-4">
      <Field label="Категория" htmlFor="category">
        <Select
          id="category"
          value={categorySlug}
          onChange={(event) => setCategorySlug(event.target.value)}
        >
          {categories.map((option) => (
            <option key={option.slug} value={option.slug}>
              {option.name}
              {option.mode === "qa" ? " — вопрос-ответ" : ""}
            </option>
          ))}
        </Select>
      </Field>

      <Field
        label={mode === "qa" ? "Вопрос" : "Заголовок"}
        htmlFor="title"
        hint={mode === "qa" ? "Сформулируйте так, чтобы на это можно было ответить." : undefined}
      >
        <Input
          id="title"
          value={title}
          maxLength={180}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="О чём тема?"
        />
      </Field>

      <Field label="Сообщение" htmlFor="body" error={error ?? undefined}>
        <MarkdownEditor
          id="body"
          value={body}
          onChange={setBody}
          minRows={10}
          placeholder="Опишите подробно. Поддерживается Markdown."
        />
      </Field>

      <Field label="Теги" htmlFor="tags" hint="Через запятую, до пяти штук — необязательно">
        <Input
          id="tags"
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          placeholder="например: настройка, docker"
        />
      </Field>

      <PollEditor value={poll} onChange={setPoll} />

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.back()} disabled={pending}>
          Отмена
        </Button>
        <Button onClick={submit} disabled={pending || title.trim().length < 3 || !body.trim()}>
          {pending ? "Публикуем…" : "Опубликовать"}
        </Button>
      </div>
    </Card>
  );
}
