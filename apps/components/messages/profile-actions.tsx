"use client";

import { MessageSquare, UserMinus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { toggleIgnoreAction } from "@/app/actions/messaging";
import { Button } from "@/components/ui/button";

/**
 * Действия на чужом профиле. Игнор — решение самого участника и действует только
 * для него: заигнорированный не увидит ни запрета, ни причины.
 */
export function ProfileActions({
  username,
  ignored,
  canIgnore
}: {
  username: string;
  ignored: boolean;
  canIgnore: boolean;
}) {
  const router = useRouter();
  const [isIgnored, setIsIgnored] = useState(ignored);
  const [pending, startTransition] = useTransition();

  function toggle() {
    startTransition(async () => {
      const result = await toggleIgnoreAction(username);

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setIsIgnored(result.ignored);
      toast.success(result.ignored ? "Вы больше не получите от него сообщений" : "Игнор снят");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap gap-2">
      {!isIgnored ? (
        <Button asChild size="sm" variant="outline">
          <Link href={`/messages/new?to=${username}`}>
            <MessageSquare /> Написать
          </Link>
        </Button>
      ) : null}

      {canIgnore ? (
        <Button
          size="sm"
          variant={isIgnored ? "secondary" : "ghost"}
          onClick={toggle}
          disabled={pending}
        >
          {isIgnored ? <UserPlus /> : <UserMinus />}
          {isIgnored ? "Снять игнор" : "Игнорировать"}
        </Button>
      ) : null}
    </div>
  );
}
