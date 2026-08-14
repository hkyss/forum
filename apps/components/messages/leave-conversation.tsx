"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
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

export function LeaveConversation({
  conversationId,
  disabled
}: {
  conversationId: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  if (disabled) return null;

  function leave() {
    startTransition(async () => {
      const result = await leaveConversationAction(conversationId);

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setOpen(false);
      toast.success("Вы вышли из диалога");
      router.push("/messages");
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <LogOut /> Выйти
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Выйти из диалога?</DialogTitle>
          <DialogDescription>
            Новые сообщения перестанут приходить. Переписка останется доступной для чтения, но
            писать в неё будет нельзя.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Отмена
          </Button>
          <Button variant="destructive" onClick={leave} disabled={pending}>
            {pending ? "Выходим…" : "Выйти"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
