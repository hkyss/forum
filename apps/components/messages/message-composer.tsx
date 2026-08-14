"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { sendMessageAction } from "@/app/actions/messaging";
import { MarkdownEditor } from "@/components/forum/markdown-editor";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function MessageComposer({ conversationId }: { conversationId: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!body.trim()) return;

    startTransition(async () => {
      const result = await sendMessageAction({ conversationId, body });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setBody("");
      router.refresh();
    });
  }

  return (
    <Card className="p-4">
      <MarkdownEditor
        value={body}
        onChange={setBody}
        minRows={4}
        placeholder="Ответить. Поддерживается Markdown, файлы можно перетащить сюда."
      />

      <div className="mt-3 flex justify-end">
        <Button onClick={submit} disabled={pending || !body.trim()}>
          {pending ? "Отправляем…" : "Отправить"}
        </Button>
      </div>
    </Card>
  );
}
