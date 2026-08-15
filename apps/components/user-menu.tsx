"use client";

import { Bookmark, LogOut, Monitor, Moon, Settings, Shield, Sun, Ticket, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTheme } from "@/components/theme-provider";
import { Avatar } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth/client";
import type { Role } from "@/lib/db/schema";

export function UserMenu({
  user,
  canInvite
}: {
  user: { name: string; username: string; image: string | null; role: Role };
  /** Invites appear only when the member is allowed to invite at all. */
  canInvite: boolean;
}) {
  const t = useTranslations("nav");
  const router = useRouter();
  const { theme, setTheme } = useTheme();

  async function handleSignOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="ml-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={t("profile")}
      >
        <Avatar name={user.name} src={user.image} size="sm" />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end">
        <DropdownMenuLabel>@{user.username}</DropdownMenuLabel>
        <DropdownMenuSeparator />

        <DropdownMenuItem asChild>
          <Link href={`/u/${user.username}`}>
            <User /> {t("profile")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/bookmarks">
            <Bookmark /> {t("bookmarks")}
          </Link>
        </DropdownMenuItem>
        {canInvite ? (
          <DropdownMenuItem asChild>
            <Link href="/invites">
              <Ticket /> {t("invites")}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings /> {t("settings")}
          </Link>
        </DropdownMenuItem>

        {user.role === "admin" ? (
          <DropdownMenuItem asChild>
            <Link href="/admin">
              <Shield /> {t("admin")}
            </Link>
          </DropdownMenuItem>
        ) : null}

        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t("theme")}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => setTheme("light")}>
          <Sun /> {t("themeLight")} {theme === "light" ? "✓" : ""}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTheme("dark")}>
          <Moon /> {t("themeDark")} {theme === "dark" ? "✓" : ""}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTheme("system")}>
          <Monitor /> {t("themeSystem")} {theme === "system" ? "✓" : ""}
        </DropdownMenuItem>

        <DropdownMenuSeparator />
        <DropdownMenuItem tone="danger" onSelect={handleSignOut}>
          <LogOut /> {t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
