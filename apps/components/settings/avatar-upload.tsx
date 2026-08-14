"use client";

import { Loader2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

export function AvatarUpload({ name, image }: { name: string; image: string | null }) {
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
        toast.error(data.error ?? "Не удалось загрузить аватар");
        return;
      }

      setCurrent(data.url);
      toast.success("Аватар обновлён");
      router.refresh();
    } catch {
      toast.error("Не удалось загрузить аватар");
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
          {pending ? "Загружаем…" : "Загрузить аватар"}
        </Button>

        <p className="text-xs text-muted-foreground">
          Картинка обрезается до квадрата. Данные съёмки из файла не сохраняются.
        </p>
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
