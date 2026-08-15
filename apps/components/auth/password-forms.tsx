"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input, PasswordInput } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export function ForgotPasswordForm() {
  const t = useTranslations("auth");
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);
    // The answer is the same whether the address exists or not: otherwise this form becomes
    // a way to test whether someone else is registered here.
    setSent(true);
  }

  if (sent) {
    return (
      <Alert tone="success" className="mt-4">
        {t("resetSentIfExists")}
      </Alert>
    );
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      <Field label={t("email")} htmlFor="email" required>
        <Input
          id="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? t("sending") : t("sendResetLink")}
      </Button>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const t = useTranslations("auth");
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (password !== repeat) {
      setError(t("passwordsDiffer"));
      return;
    }

    setPending(true);
    const { error: failure } = await authClient.resetPassword({ newPassword: password, token });
    setPending(false);

    if (failure) {
      setError(t("resetLinkExpired"));
      return;
    }

    router.push("/sign-in");
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label={t("newPassword")} htmlFor="password" hint={t("passwordHint")} required>
        <PasswordInput
          id="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>

      <Field label={t("passwordAgain")} htmlFor="repeat" required>
        <PasswordInput
          id="repeat"
          required
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? t("saving") : t("setPassword")}
      </Button>
    </form>
  );
}
