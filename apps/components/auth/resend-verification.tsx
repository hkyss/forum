"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export function ResendVerification({ email }: { email: string }) {
  const t = useTranslations("auth");
  const [pending, setPending] = useState(false);
  const [sentAt, setSentAt] = useState<number | null>(null);

  // Resending no more than once a minute: otherwise the button becomes a way to mail
  // somebody else's address repeatedly.
  const cooldown = sentAt ? Math.max(0, 60 - Math.floor((Date.now() - sentAt) / 1000)) : 0;

  async function resend() {
    setPending(true);
    await authClient.sendVerificationEmail({ email, callbackURL: "/" });
    setPending(false);
    setSentAt(Date.now());
    toast.success(t("letterResent"));
  }

  return (
    <Button variant="outline" className="mt-4" onClick={resend} disabled={pending || cooldown > 0}>
      {cooldown > 0 ? t("resendIn", { seconds: cooldown }) : t("resendVerification")}
    </Button>
  );
}
