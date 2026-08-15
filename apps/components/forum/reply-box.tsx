"use client";

import { CornerUpLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { replyToTopicAction } from "@/app/actions/forum";
import { MarkdownEditor } from "@/components/forum/markdown-editor";
import { REPLY_FIELD_ID, useComposer } from "@/components/forum/reply-composer";
import { Button } from "@/components/ui/button";
import { useServerError } from "@/components/server-error";

export function ReplyBox({ topicId, topicSlug }: { topicId: string; topicSlug: string }) {
  const t = useTranslations("forum");
  const common = useTranslations("common");
  const serverError = useServerError();
  const composer = useComposer();
  // Without a composer around it the field still works — it just answers the topic itself.
  const [ownBody, setOwnBody] = useState("");
  const body = composer ? composer.body : ownBody;
  const setBody = composer ? composer.setBody : setOwnBody;
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function submit() {
    if (!body.trim()) return;

    startTransition(async () => {
      const result = await replyToTopicAction({
        topicId,
        body,
        replyToPostId: composer?.target?.postId
      });

      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }

      if (composer) composer.reset();
      else setOwnBody("");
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

      {composer?.target ? (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <CornerUpLeft className="size-3.5 shrink-0" />
          {t("inReplyTo", { name: composer.target.author })}
          <button
            type="button"
            onClick={composer.release}
            className="underline underline-offset-4 hover:text-foreground"
          >
            {common("cancel")}
          </button>
        </p>
      ) : null}

      <MarkdownEditor
        id={REPLY_FIELD_ID}
        value={body}
        onChange={setBody}
        placeholder={t("postPlaceholder")}
      />

      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{t("mentionHint")}</p>
        <Button onClick={submit} disabled={pending || !body.trim()}>
          {pending ? t("publishing") : t("publish")}
        </Button>
      </div>
    </section>
  );
}
