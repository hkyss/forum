"use client";

import { TicketPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createInviteAction } from "@/app/actions/invites";
import { useServerError } from "@/components/server-error";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { INVITE_MAX_USES } from "@/lib/invites/code";

/**
 * Issuing a code. A member fills in one field at most — the address of the
 * person they mean; the rest is the staff's business, so those fields only
 * appear for the staff.
 */
export function InviteForm({
  staff,
  defaultExpiryDays
}: {
  staff: boolean;
  defaultExpiryDays: number;
}) {
  const t = useTranslations("invites");
  const serverError = useServerError();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [uses, setUses] = useState(1);
  const [days, setDays] = useState(defaultExpiryDays);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await createInviteAction({
        email: email.trim() || undefined,
        uses: staff ? uses : undefined,
        expiresInDays: staff ? days : undefined
      });

      if (!result.ok) {
        setError(serverError(result.error));
        return;
      }

      setEmail("");
      toast.success(result.sent ? t("letterSent", { email: email.trim() }) : t("created"));
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      <Field label={t("form.email")} htmlFor="invite-email" hint={t("form.emailHint")}>
        <Input
          id="invite-email"
          type="email"
          autoComplete="off"
          placeholder="friend@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>

      {staff ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("form.uses")} htmlFor="invite-uses" hint={t("form.usesHint")}>
            <Input
              id="invite-uses"
              type="number"
              min={1}
              max={INVITE_MAX_USES}
              value={uses}
              onChange={(event) => setUses(Number(event.target.value))}
            />
          </Field>

          <Field label={t("form.expiry")} htmlFor="invite-days" hint={t("form.expiryHint")}>
            <Input
              id="invite-days"
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            />
          </Field>
        </div>
      ) : null}

      <Button type="submit" disabled={pending}>
        <TicketPlus /> {pending ? t("form.submitting") : t("form.submit")}
      </Button>
    </form>
  );
}
