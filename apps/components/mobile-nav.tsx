"use client";

import { Menu } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";

/**
 * The header's links where the row is too narrow to hold them. The wide header sets them out
 * in the open and this menu is never rendered there; on a phone they are here rather than
 * nowhere, which is what a hidden nav with no menu behind it amounts to.
 *
 * The four links are the same for everyone, so the menu can be a client component without
 * telling a guest anything the server would not have told them.
 */
export function MobileNav() {
  const t = useTranslations("nav");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="-mx-2 sm:hidden" aria-label={t("menu")}>
          <Menu />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start">
        <DropdownMenuItem asChild>
          <Link href="/latest">{t("latest")}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/tags">{t("tags")}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/members">{t("members")}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/badges">{t("badges")}</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
