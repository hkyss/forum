"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { setPostVisibilityAction } from "@/app/actions/moderation";
import { Button } from "@/components/ui/button";
import { useServerError } from "@/components/server-error";

/**
 * Hiding a single post, and taking it back into the open. It stands in the post's own row of
 * actions rather than in the topic's menu, because it is the one moderator decision that is
 * about this post and not about the conversation.
 */
export function PostVisibility({
  postId,
  hidden
}: {
  postId: string;
  /** The post's current state, so the button says what it will do rather than what it did. */
  hidden: boolean;
}) {
  const t = useTranslations("forum");
  const serverError = useServerError();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-7"
      disabled={pending}
      title={hidden ? t("showPost") : t("hidePost")}
      aria-label={hidden ? t("showPost") : t("hidePost")}
      onClick={() =>
        startTransition(async () => {
          const result = await setPostVisibilityAction({
            postId,
            state: hidden ? "visible" : "hidden"
          });

          if (!result.ok) {
            toast.error(serverError(result.error));
            return;
          }

          toast.success(hidden ? t("postShown") : t("postHidden"));
          router.refresh();
        })
      }
    >
      {hidden ? <Eye /> : <EyeOff />}
    </Button>
  );
}
