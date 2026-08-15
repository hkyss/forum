import { eq } from "drizzle-orm";
import { db } from "../db";
import { emailLog, type EmailKind, type EmailState } from "../db/schema";

/**
 * Writing a letter down. Every letter the forum decides to send passes through here first, so
 * the log is the whole account and not the part that happened to work.
 *
 * Nothing here throws: accounting must not cost a letter. A log that is unavailable is a lost
 * line in the admin panel, not a member left without a password reset.
 */
export async function recordLetter(entry: {
  kind: EmailKind;
  recipient: string;
  subject: string;
  state: EmailState;
  reason?: string | null;
}): Promise<string | null> {
  try {
    const [row] = await db
      .insert(emailLog)
      .values({
        kind: entry.kind,
        recipient: entry.recipient,
        subject: entry.subject,
        state: entry.state,
        reason: entry.reason ?? null,
        settledAt: entry.state === "queued" ? null : new Date()
      })
      .returning({ id: emailLog.id });

    return row?.id ?? null;
  } catch (error) {
    console.error("[mail] the letter could not be written to the log", error);
    return null;
  }
}

/** How it ended: sent, blocked at the last moment, or refused by the mail server. */
export async function settleLetter(
  id: string | null | undefined,
  state: EmailState,
  reason?: string | null
): Promise<void> {
  if (!id) return;

  try {
    await db
      .update(emailLog)
      .set({ state, reason: reason ?? null, settledAt: new Date() })
      .where(eq(emailLog.id, id));
  } catch (error) {
    console.error("[mail] the outcome of a letter could not be written to the log", error);
  }
}
