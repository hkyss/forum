"use client";

import { ChevronDown, ChevronUp, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { deleteCategoryAction, moveCategoryAction } from "@/app/actions/admin-categories";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import type { AdminCategory } from "@/lib/admin/categories";
import { cn } from "@/lib/utils";
import { useServerError } from "@/components/server-error";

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
  const t = useTranslations("admin");
  const serverError = useServerError();
  const common = useTranslations("common");
  const cat = useTranslations("category");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function move(direction: "up" | "down") {
    startTransition(async () => {
      const result = await moveCategoryAction(item.id, direction);
      if (!result.ok) toast.error(serverError(result.error));
      else router.refresh();
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await deleteCategoryAction(item.id);

      if (!result.ok) {
        // The refusal here is meaningful: it explains what is stopping the deletion.
        toast.error(serverError(result.error));
        return;
      }

      toast.success(t("categoryDeleted"));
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

          {item.mode === "qa" ? <Badge tone="outline">{cat("modeQa")}</Badge> : null}
          {item.isArchived ? <Badge tone="neutral">{cat("archived")}</Badge> : null}
          {item.minRoleRead !== "guest" ? (
            <Badge tone="warning">
              {t("visibleTo", { role: t(`readRoles.${item.minRoleRead}`) })}
            </Badge>
          ) : null}
          {item.moderators.length ? (
            <Badge tone="outline">
              {t("moderatorsList", {
                names: item.moderators.map((person) => person.username).join(", ")
              })}
            </Badge>
          ) : null}
        </div>

        <p className="mt-0.5 text-xs text-muted-foreground">
          <span className="tnum">{item.topicsCount}</span> {t("topicsWord")} ·{" "}
          <span className="tnum">{item.postsCount}</span> {t("postsWord")}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={t("moveUp")}
          disabled={pending || isFirst}
          onClick={() => move("up")}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={t("moveDown")}
          disabled={pending || isLast}
          onClick={() => move("down")}
        >
          <ChevronDown />
        </Button>
        <Button asChild variant="ghost" size="icon" className="size-8" aria-label={common("edit")}>
          <Link href={`/admin/categories/${item.id}`}>
            <Pencil />
          </Link>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={common("delete")}
          title={empty ? common("delete") : t("deleteOnlyEmpty")}
          disabled={pending || !empty}
          onClick={remove}
        >
          <Trash2 />
        </Button>
      </div>
    </div>
  );
}
