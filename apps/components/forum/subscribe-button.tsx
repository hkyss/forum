"use client";

import { Bell, BellOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { toggleSubscriptionAction } from "@/app/actions/interactions";
import { Button } from "@/components/ui/button";
import { useServerError } from "@/components/server-error";

export function SubscribeButton({
  topicId,
  topicSlug,
  subscribed
}: {
  topicId: string;
  topicSlug: string;
  subscribed: boolean;
}) {
  const t = useTranslations("forum");
  const serverError = useServerError();
  const [active, setActive] = useState(subscribed);
  const [pending, startTransition] = useTransition();

  function toggle() {
    setActive((value) => !value);

    startTransition(async () => {
      const result = await toggleSubscriptionAction({
        targetType: "topic",
        targetId: topicId,
        path: `/t/${topicSlug}`
      });

      if (!result.ok) {
        setActive(subscribed);
        toast.error(serverError(result.error));
        return;
      }

      toast.success(result.subscribed ? t("subscribeToast") : t("unsubscribeToast"));
    });
  }

  return (
    <Button
      variant={active ? "secondary" : "outline"}
      size="sm"
      onClick={toggle}
      disabled={pending}
    >
      {active ? <Bell /> : <BellOff />}
      {active ? t("subscribed") : t("subscribe")}
    </Button>
  );
}
