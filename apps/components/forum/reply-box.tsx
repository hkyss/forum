"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { replyToTopicAction } from "@/app/actions/forum";
import { MarkdownEditor } from "@/components/forum/markdown-editor";
import { Button } from "@/components/ui/button";
import { useServerError } from "@/components/server-error";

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
  const t = useTranslations("forum");
  const serverError = useServerError();
  const [body, setBody] = useState(initialBody);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function submit() {
    if (!body.trim()) return;

    startTransition(async () => {
      const result = await replyToTopicAction({ topicId, body, replyToPostId });

      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }

      setBody("");
      toast.success(t("replyPublished"));
      router.push(result.redirectTo ?? `/t/${topicSlug}`);
      router.refresh();
    });
  }

  return (
    <section className="border-t border-border pt-5">
      <h2 className="mb-3 text-xs font-medium tracking-[0.14em] text-muted-foreground uppercase">
        {t("reply")}
      </h2>

      <MarkdownEditor value={body} onChange={setBody} placeholder={t("postPlaceholder")} />

      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t("mentionHint")}</p>
        <Button onClick={submit} disabled={pending || !body.trim()}>
          {pending ? t("publishing") : t("publish")}
        </Button>
      </div>
    </section>
  );
}
