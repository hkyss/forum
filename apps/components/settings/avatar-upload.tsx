"use client";

import { Loader2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

export function AvatarUpload({ name, image }: { name: string; image: string | null }) {
  const t = useTranslations("settings");
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState(image);
  const [pending, setPending] = useState(false);

  async function send(file: File) {
    setPending(true);

    try {
      const form = new FormData();
      form.set("file", file);
      form.set("kind", "avatar");

      const response = await fetch("/api/uploads", { method: "POST", body: form });
      const data = (await response.json()) as { url?: string; error?: string };

      if (!response.ok || !data.url) {
        toast.error(data.error ?? t("avatarFailed"));
        return;
      }

      setCurrent(data.url);
      toast.success(t("avatarUpdated"));
      router.refresh();
    } catch {
      toast.error(t("avatarFailed"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <Avatar name={name} src={current} size="lg" />

      <div className="space-y-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => inputRef.current?.click()}
        >
          {pending ? <Loader2 className="animate-spin" /> : <Upload />}
          {pending ? t("uploading") : t("uploadAvatar")}
        </Button>

        <p className="text-xs text-muted-foreground">{t("avatarHint")}</p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void send(file);
        }}
      />
    </div>
  );
}
