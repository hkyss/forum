"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { leaveConversationAction } from "@/app/actions/messaging";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";
import { useServerError } from "@/components/server-error";

export function LeaveConversation({
  conversationId,
  disabled
}: {
  conversationId: string;
  disabled?: boolean;
}) {
  const t = useTranslations("messages");
  const serverError = useServerError();
  const common = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  if (disabled) return null;

  function leave() {
    startTransition(async () => {
      const result = await leaveConversationAction(conversationId);

      if (!result.ok) {
        toast.error(serverError(result.error));
        return;
      }

      setOpen(false);
      toast.success(t("leftToast"));
      router.push("/messages");
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <LogOut /> {t("leave")}
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("leaveTitle")}</DialogTitle>
          <DialogDescription>{t("leaveBody")}</DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            {common("cancel")}
          </Button>
          <Button variant="destructive" onClick={leave} disabled={pending}>
            {pending ? t("leaving") : t("leave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
