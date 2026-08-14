"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export function SignInForm({ nextUrl }: { nextUrl: string }) {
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
      // Better Auth различает «неверный пароль» и «почта не подтверждена»,
      // и второе стоит показать честно — иначе человек не поймёт, что делать.
      setError(
        failure.status === 403
          ? "Подтвердите адрес почты — мы отправили письмо при регистрации"
          : "Неверная почта или пароль"
      );
      return;
    }

    router.push(nextUrl);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label="Электронная почта" htmlFor="email">
        <Input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>

      <Field label="Пароль" htmlFor="password">
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Входим…" : "Войти"}
      </Button>

      <p className="text-center text-sm">
        <Link href="/forgot-password" className="text-muted-foreground hover:text-foreground">
          Забыли пароль?
        </Link>
      </p>
    </form>
  );
}
