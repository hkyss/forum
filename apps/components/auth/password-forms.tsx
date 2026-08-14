"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);
    // Ответ одинаковый независимо от того, есть такой адрес или нет: иначе
    // форму можно использовать, чтобы проверять чужие адреса на регистрацию.
    setSent(true);
  }

  if (sent) {
    return (
      <Alert tone="success" className="mt-4">
        Если такой адрес зарегистрирован, письмо со ссылкой уже отправлено.
      </Alert>
    );
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      <Field label="Электронная почта" htmlFor="email">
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
        {pending ? "Отправляем…" : "Прислать ссылку"}
      </Button>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (password !== repeat) {
      setError("Пароли не совпадают");
      return;
    }

    setPending(true);
    const { error: failure } = await authClient.resetPassword({ newPassword: password, token });
    setPending(false);

    if (failure) {
      setError("Ссылка устарела. Запросите восстановление заново.");
      return;
    }

    router.push("/sign-in");
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label="Новый пароль" htmlFor="password" hint="Не короче восьми символов">
        <Input
          id="password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>

      <Field label="Повторите пароль" htmlFor="repeat">
        <Input
          id="repeat"
          type="password"
          required
          autoComplete="new-password"
          value={repeat}
          onChange={(event) => setRepeat(event.target.value)}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Сохраняем…" : "Задать пароль"}
      </Button>
    </form>
  );
}
