"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { startConversationAction } from "@/app/actions/messaging";
import { MarkdownEditor } from "@/components/forum/markdown-editor";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { useServerError } from "@/components/server-error";

export function NewConversationForm({ initialRecipient }: { initialRecipient: string }) {
  const t = useTranslations("messages");
  const serverError = useServerError();
  const common = useTranslations("common");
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
      setError(t("pickRecipient"));
      return;
    }

    startTransition(async () => {
      const result = await startConversationAction({ usernames, subject, body });

      if (!result.ok) {
        setError(serverError(result.error));
        toast.error(serverError(result.error));
        return;
      }

      router.push(`/messages/${result.conversationId}`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label={t("to")} htmlFor="recipients" hint={t("toHint")} required>
        <Input
          id="recipients"
          value={recipients}
          onChange={(event) => setRecipients(event.target.value)}
          placeholder="olga"
        />
      </Field>

      <Field label={t("subject")} htmlFor="subject" required>
        <Input
          id="subject"
          maxLength={180}
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
          placeholder={t("subjectPlaceholder")}
        />
      </Field>

      <Field label={t("message")} htmlFor="pm-body" required>
        <MarkdownEditor
          id="pm-body"
          value={body}
          onChange={setBody}
          minRows={8}
          placeholder={t("bodyPlaceholder")}
        />
      </Field>

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => router.back()} disabled={pending}>
          {common("cancel")}
        </Button>
        <Button
          onClick={submit}
          disabled={pending || subject.trim().length < 2 || !body.trim() || !recipients.trim()}
        >
          {pending ? t("sending") : t("send")}
        </Button>
      </div>
    </div>
  );
}
