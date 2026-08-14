"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { startConversationAction } from "@/app/actions/messaging";
import { MarkdownEditor } from "@/components/forum/markdown-editor";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";

export function NewConversationForm({ initialRecipient }: { initialRecipient: string }) {
  const router = useRouter();
  const [recipients, setRecipients] = useState(initialRecipient);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null);

    const usernames = recipients
      .split(/[\s,]+/)
      .map((value) => value.trim().replace(/^@/, ""))
      .filter(Boolean);

    if (usernames.length === 0) {
      setError("Укажите хотя бы одного собеседника");
      return;
    }

    startTransition(async () => {
      const result = await startConversationAction({ usernames, subject, body });

      if (!result.ok) {
        setError(result.error);
        toast.error(result.error);
        return;
      }

      router.push(`/messages/${result.conversationId}`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field
        label="Кому"
        htmlFor="recipients"
        hint="Имена участников через запятую, например: olga, ivan"
      >
        <Input
          id="recipients"
          value={recipients}
          onChange={(event) => setRecipients(event.target.value)}
          placeholder="olga"
        />
      </Field>

      <Field label="Тема" htmlFor="subject">
        <Input
          id="subject"
          maxLength={180}
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
          placeholder="О чём разговор?"
        />
      </Field>

      <Field label="Сообщение" htmlFor="pm-body">
        <MarkdownEditor
          id="pm-body"
          value={body}
          onChange={setBody}
          minRows={8}
          placeholder="Текст сообщения. Поддерживается Markdown."
        />
      </Field>

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.back()} disabled={pending}>
          Отмена
        </Button>
        <Button
          onClick={submit}
          disabled={pending || subject.trim().length < 2 || !body.trim() || !recipients.trim()}
        >
          {pending ? "Отправляем…" : "Отправить"}
        </Button>
      </div>
    </div>
  );
}
