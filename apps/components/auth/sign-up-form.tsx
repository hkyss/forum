"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";
import { isInviteRefusal, normalizeInviteCode } from "@/lib/invites/code";

export function SignUpForm({
  requireInvite,
  defaultInvite = ""
}: {
  requireInvite: boolean;
  /** The code from an invite link: they already followed it, so there is nothing to type. */
  defaultInvite?: string;
}) {
  const t = useTranslations("auth");
  const common = useTranslations("common");
  const inviteText = useTranslations("invites");
  const router = useRouter();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [invite, setInvite] = useState(() => normalizeInviteCode(defaultInvite));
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

    const { error: failure } = await authClient.signUp.email({
      email,
      password,
      name: name.trim() || username,
      // additionalFields are declared in the Better Auth configuration, so they travel in
      // the same request rather than in a separate profile update.
      username: username.trim().toLowerCase(),
      ...(requireInvite ? { inviteCode: invite } : {})
    } as Parameters<typeof authClient.signUp.email>[0]);

    setPending(false);

    if (failure) {
      // An invite refusal arrives as the name of its reason: the server cannot reach the
      // message catalogue, while here the reader and their language are already known.
      setError(
        isInviteRefusal(failure.message)
          ? inviteText(`errors.${failure.message}`)
          : (failure.message ?? t("signUpFailed"))
      );
      return;
    }

    router.push(`/verify-email?email=${encodeURIComponent(email)}`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label={t("username")} htmlFor="username" hint={t("usernameHint")}>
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

      <Field label={t("displayName")} htmlFor="name" hint={common("optional")}>
        <Input
          id="name"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>

      <Field label={t("email")} htmlFor="email">
        <Input
          id="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>

      <Field label={t("password")} htmlFor="password" hint={t("passwordHint")}>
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

      <Field label={t("passwordAgain")} htmlFor="repeat">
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
        <Field label={t("inviteCode")} htmlFor="invite" hint={t("inviteCodeHint")}>
          <Input
            id="invite"
            required
            autoComplete="off"
            spellCheck={false}
            className="font-mono uppercase tracking-wider"
            value={invite}
            // The code travels by mail and by messenger, so it arrives in any case and with
            // anything in place of the dashes — normalise it as it is typed.
            onChange={(event) => setInvite(normalizeInviteCode(event.target.value))}
          />
        </Field>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? t("creating") : t("signUp")}
      </Button>
    </form>
  );
}
