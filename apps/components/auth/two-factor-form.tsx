"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export function TwoFactorForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);

    const result = useBackup
      ? await authClient.twoFactor.verifyBackupCode({ code })
      : await authClient.twoFactor.verifyTotp({ code });

    setPending(false);

    if (result.error) {
      setError(useBackup ? "Резервный код не подошёл" : "Код не подошёл");
      return;
    }

    router.push("/");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label={useBackup ? "Резервный код" : "Код из приложения"} htmlFor="code">
        <Input
          id="code"
          required
          autoFocus
          inputMode={useBackup ? "text" : "numeric"}
          autoComplete="one-time-code"
          value={code}
          onChange={(event) => setCode(event.target.value.trim())}
        />
      </Field>

      <Button type="submit" className="w-full" disabled={pending || !code}>
        {pending ? "Проверяем…" : "Подтвердить"}
      </Button>

      <button
        type="button"
        className="w-full text-center text-sm text-muted-foreground hover:text-foreground"
        onClick={() => {
          setUseBackup((value) => !value);
          setCode("");
          setError(null);
        }}
      >
        {useBackup ? "Ввести код из приложения" : "Использовать резервный код"}
      </button>
    </form>
  );
}
