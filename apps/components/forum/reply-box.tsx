"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { replyToTopicAction } from "@/app/actions/forum";
import { MarkdownEditor } from "@/components/forum/markdown-editor";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function ReplyBox({
  topicId,
  topicSlug,
  replyToPostId,
  initialBody = ""
}: {
  topicId: string;
  topicSlug: string;
  replyToPostId?: string;
  initialBody?: string;
}) {
  const [body, setBody] = useState(initialBody);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function submit() {
    if (!body.trim()) return;

    startTransition(async () => {
      const result = await replyToTopicAction({ topicId, body, replyToPostId });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setBody("");
      toast.success("Ответ опубликован");
      router.push(result.redirectTo ?? `/t/${topicSlug}`);
      router.refresh();
    });
  }

  return (
    <Card className="p-4">
      <h2 className="mb-2 text-sm font-medium">Ответить</h2>

      <MarkdownEditor
        value={body}
        onChange={setBody}
        placeholder="Напишите ответ. Поддерживается Markdown."
      />

      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Упоминание через @имя уведомит участника.
        </p>
        <Button onClick={submit} disabled={pending || !body.trim()}>
          {pending ? "Публикуем…" : "Опубликовать"}
        </Button>
      </div>
    </Card>
  );
}
