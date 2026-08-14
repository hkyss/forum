"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setCategoryModeratorsAction } from "@/app/actions/admin-categories";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function CategoryModerators({
  categoryId,
  moderators
}: {
  categoryId: string;
  moderators: { userId: string; username: string; name: string }[];
}) {
  const router = useRouter();
  const [current, setCurrent] = useState(moderators.map((person) => person.username));
  const [input, setInput] = useState("");
  const [pending, startTransition] = useTransition();

  /** Список отправляется целиком: сервер выставляет ровно то, что пришло. */
  function save(next: string[]) {
    startTransition(async () => {
      const result = await setCategoryModeratorsAction({ id: categoryId, usernames: next });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setCurrent(result.assigned);
      setInput("");
      router.refresh();
    });
  }

  function add() {
    const name = input.trim().replace(/^@/, "").toLowerCase();
    if (!name) return;
    if (current.includes(name)) {
      toast.error("Этот участник уже модератор категории");
      setInput("");
      return;
    }
    save([...current, name]);
  }

  return (
    <div className="mt-3 space-y-3">
      {current.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {current.map((username) => (
            <Badge key={username} tone="primary" className="gap-1.5 py-1 pl-2.5 pr-1.5">
              @{username}
              <button
                type="button"
                aria-label={`Убрать @${username}`}
                disabled={pending}
                onClick={() => save(current.filter((item) => item !== username))}
                className="rounded-full p-0.5 hover:bg-background/50"
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Отдельных модераторов у категории нет.</p>
      )}

      <div className="flex gap-2">
        <Input
          value={input}
          placeholder="имя участника"
          disabled={pending}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button variant="outline" onClick={add} disabled={pending || !input.trim()}>
          Добавить
        </Button>
      </div>
    </div>
  );
}
