"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export function SignUpForm({ requireInvite }: { requireInvite: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [invite, setInvite] = useState("");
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

    const { error: failure } = await authClient.signUp.email({
      email,
      password,
      name: name.trim() || username,
      // additionalFields объявлены в конфигурации Better Auth, поэтому уходят
      // тем же запросом, а не отдельным обновлением профиля.
      username: username.trim().toLowerCase(),
      ...(requireInvite ? { inviteCode: invite } : {})
    } as Parameters<typeof authClient.signUp.email>[0]);

    setPending(false);

    if (failure) {
      setError(failure.message ?? "Не удалось зарегистрироваться");
      return;
    }

    router.push(`/verify-email?email=${encodeURIComponent(email)}`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field
        label="Имя участника"
        htmlFor="username"
        hint="Латиница, цифры и дефис. Появится в адресе профиля."
      >
        <Input
          id="username"
          required
          minLength={2}
          maxLength={30}
          pattern="[A-Za-z0-9_\-]+"
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
        />
      </Field>

      <Field label="Отображаемое имя" htmlFor="name" hint="Необязательно">
        <Input
          id="name"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>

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

      <Field label="Пароль" htmlFor="password" hint="Не короче восьми символов">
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

      {requireInvite ? (
        <Field label="Код приглашения" htmlFor="invite">
          <Input
            id="invite"
            required
            value={invite}
            onChange={(event) => setInvite(event.target.value)}
          />
        </Field>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Создаём…" : "Зарегистрироваться"}
      </Button>
    </form>
  );
}
