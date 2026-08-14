"use client";

import { ChevronDown, ChevronUp, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { deleteCategoryAction, moveCategoryAction } from "@/app/actions/admin-categories";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import type { AdminCategory } from "@/lib/admin/categories";
import { cn } from "@/lib/utils";

const ROLE_LABEL: Record<string, string> = {
  guest: "всем",
  member: "участникам",
  moderator: "модераторам",
  admin: "админам"
};

export function CategoryTree({ categories }: { categories: AdminCategory[] }) {
  return (
    <Card className="divide-y divide-border">
      {categories.map((item, index) => (
        <div key={item.id}>
          <CategoryRow item={item} isFirst={index === 0} isLast={index === categories.length - 1} />

          {item.children.map((child, childIndex) => (
            <CategoryRow
              key={child.id}
              item={child}
              nested
              isFirst={childIndex === 0}
              isLast={childIndex === item.children.length - 1}
            />
          ))}
        </div>
      ))}
    </Card>
  );
}

function CategoryRow({
  item,
  nested,
  isFirst,
  isLast
}: {
  item: AdminCategory;
  nested?: boolean;
  isFirst: boolean;
  isLast: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function move(direction: "up" | "down") {
    startTransition(async () => {
      const result = await moveCategoryAction(item.id, direction);
      if (!result.ok) toast.error(result.error);
      else router.refresh();
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await deleteCategoryAction(item.id);

      if (!result.ok) {
        // Отказ здесь содержательный: он объясняет, что мешает удалить.
        toast.error(result.error);
        return;
      }

      toast.success("Категория удалена");
      router.refresh();
    });
  }

  const empty = item.topicsCount === 0 && item.children.length === 0;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 px-4 py-3",
        nested && "border-t border-border/60 pl-10"
      )}
    >
      <span
        className="size-3 shrink-0 rounded-full"
        style={{ backgroundColor: item.color ?? "var(--muted-foreground)" }}
        aria-hidden
      />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/admin/categories/${item.id}`} className="font-medium hover:text-primary">
            {item.name}
          </Link>
          <code className="text-xs text-muted-foreground">/c/{item.slug}</code>

          {item.mode === "qa" ? <Badge tone="primary">Вопрос-ответ</Badge> : null}
          {item.isArchived ? <Badge tone="neutral">В архиве</Badge> : null}
          {item.minRoleRead !== "guest" ? (
            <Badge tone="warning">видно {ROLE_LABEL[item.minRoleRead]}</Badge>
          ) : null}
          {item.moderators.length ? (
            <Badge tone="outline">
              модераторы: {item.moderators.map((person) => person.username).join(", ")}
            </Badge>
          ) : null}
        </div>

        <p className="mt-0.5 text-xs text-muted-foreground">
          {item.topicsCount} тем · {item.postsCount} сообщений
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Выше"
          disabled={pending || isFirst}
          onClick={() => move("up")}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Ниже"
          disabled={pending || isLast}
          onClick={() => move("down")}
        >
          <ChevronDown />
        </Button>
        <Button asChild variant="ghost" size="icon" className="size-8" aria-label="Изменить">
          <Link href={`/admin/categories/${item.id}`}>
            <Pencil />
          </Link>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Удалить"
          title={empty ? "Удалить" : "Удалить можно только пустую категорию"}
          disabled={pending || !empty}
          onClick={remove}
        >
          <Trash2 />
        </Button>
      </div>
    </div>
  );
}
