"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input, PasswordInput } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export function SignInForm({ nextUrl }: { nextUrl: string }) {
  const t = useTranslations("auth");
  const errors = useTranslations("errors");
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);

    const { error: failure } = await authClient.signIn.email({ email, password });

    setPending(false);

    if (failure) {
      // Better Auth tells "wrong password" apart from "email not confirmed", and the second
      // is worth showing honestly — otherwise the person cannot tell what to do next.
      setError(failure.status === 403 ? t("confirmFirst") : errors("invalidCredentials"));
      return;
    }

    router.push(nextUrl);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label={t("email")} htmlFor="email" required>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>

      <Field label={t("password")} htmlFor="password" required>
        <PasswordInput
          id="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? t("signingIn") : t("signInTitle")}
      </Button>

      <p className="text-center text-sm">
        <Link href="/forgot-password" className="text-muted-foreground hover:text-foreground">
          {t("forgotPassword")}
        </Link>
      </p>
    </form>
  );
}
