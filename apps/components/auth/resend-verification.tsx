"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export function ResendVerification({ email }: { email: string }) {
  const [pending, setPending] = useState(false);
  const [sentAt, setSentAt] = useState<number | null>(null);

  // Повторная отправка не чаще раза в минуту: иначе кнопка превращается
  // в средство рассылки писем на чужой адрес.
  const cooldown = sentAt ? Math.max(0, 60 - Math.floor((Date.now() - sentAt) / 1000)) : 0;

  async function resend() {
    setPending(true);
    await authClient.sendVerificationEmail({ email, callbackURL: "/" });
    setPending(false);
    setSentAt(Date.now());
    toast.success("Письмо отправлено ещё раз");
  }

  return (
    <Button
      variant="outline"
      className="mt-4"
      onClick={resend}
      disabled={pending || cooldown > 0}
    >
      {cooldown > 0 ? `Отправить ещё раз (${cooldown})` : "Отправить письмо ещё раз"}
    </Button>
  );
}
