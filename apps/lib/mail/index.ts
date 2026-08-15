import nodemailer, { type Transporter } from "nodemailer";
import type { EmailKind } from "../db/schema";
import { appUrl, env } from "../env";
import { enqueue, QUEUE, type SendEmailJob } from "../queue";
import { getSettings } from "../settings";
import { addressAllowed } from "./allowlist";
import { recordLetter, settleLetter } from "./log";

const globalForMail = globalThis as unknown as { __forumMailer?: Transporter };

export function mailer(): Transporter {
  if (!globalForMail.__forumMailer) {
    const config = env();
    globalForMail.__forumMailer = nodemailer.createTransport({
      host: config.MAIL_HOST,
      port: config.MAIL_PORT,
      secure: config.MAIL_SECURE,
      auth: config.MAIL_USERNAME
        ? { user: config.MAIL_USERNAME, pass: config.MAIL_PASSWORD ?? "" }
        : undefined
    });
  }
  return globalForMail.__forumMailer;
}

export type Letter = {
  /** What the letter is for. It is what the admin counts letters by. */
  kind: EmailKind;
  to: string;
  subject: string;
  /** The body. Paragraphs are separated by a blank line. */
  body: string;
  action?: { label: string; url: string };
  footnote?: string;
  unsubscribeToken?: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * One layout for every letter. Table-based with inline styles on purpose — mail clients can
 * do nothing else.
 */
export function renderLetter(letter: Letter): { html: string; text: string } {
  const site = appUrl();
  const paragraphs = letter.body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px;line-height:1.6">${escapeHtml(p.trim())}</p>`)
    .join("");

  const button = letter.action
    ? `<p style="margin:0 0 24px">
         <a href="${escapeHtml(letter.action.url)}"
            style="display:inline-block;padding:10px 20px;border-radius:8px;
                   background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600">
           ${escapeHtml(letter.action.label)}
         </a>
       </p>`
    : "";

  const unsubscribe = letter.unsubscribeToken
    ? `<p style="margin:16px 0 0;font-size:12px;color:#6b7280">
         <a href="${site}/unsubscribe/${letter.unsubscribeToken}" style="color:#6b7280">
           Unsubscribe from letters like this
         </a>
       </p>`
    : "";

  const html = `<!doctype html>
<html lang="en"><body style="margin:0;padding:24px;background:#f3f4f6;
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0"
             style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px">
        <tr><td>
          <h1 style="margin:0 0 20px;font-size:18px">${escapeHtml(letter.subject)}</h1>
          ${paragraphs}
          ${button}
          ${letter.footnote ? `<p style="margin:0;font-size:13px;color:#6b7280">${escapeHtml(letter.footnote)}</p>` : ""}
          ${unsubscribe}
        </td></tr>
      </table>
      <p style="margin:16px 0 0;font-size:12px;color:#9ca3af">
        <a href="${site}" style="color:#9ca3af">${escapeHtml(site)}</a>
      </p>
    </td></tr>
  </table>
</body></html>`;

  const text = [
    letter.subject,
    "",
    letter.body,
    letter.action ? `\n${letter.action.label}: ${letter.action.url}` : "",
    letter.footnote ? `\n${letter.footnote}` : "",
    letter.unsubscribeToken ? `\nUnsubscribe: ${site}/unsubscribe/${letter.unsubscribeToken}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  return { html, text };
}

/** Why a letter was stopped. Both are keys rather than sentences: the admin panel reads them. */
export type BlockReason = "disabled" | "not_allowlisted";

type Gate = { allowed: true } | { allowed: false; reason: BlockReason };

/**
 * The two questions asked before any letter leaves: is sending on at all, and is this address
 * one the forum may write to. Both come from the settings rather than from the environment, so
 * an admin can stop the mail of a running forum without a deploy.
 */
export async function mailGate(address: string): Promise<Gate> {
  let settings;
  try {
    settings = await getSettings();
  } catch (error) {
    // The settings share a database with the queue: if they cannot be read, nothing is going
    // to be delivered anyway. Better to let the letter through than to record a database
    // hiccup in the log as a decision an admin never made.
    console.error("[mail] settings unavailable, the letter goes on the default rules", error);
    return { allowed: true };
  }

  if (!settings.emailEnabled) return { allowed: false, reason: "disabled" };
  if (!addressAllowed(address, settings.emailAllowlist)) {
    return { allowed: false, reason: "not_allowlisted" };
  }
  return { allowed: true };
}

/**
 * Puts a letter on the queue. The worker does the sending.
 *
 * A stopped letter is written down and goes no further — the caller learns nothing either way,
 * because none of them has anything to do differently: a member who registers is told to check
 * their mail whether or not the forum is allowed to write to them.
 */
export async function sendLetter(letter: Letter): Promise<void> {
  const gate = await mailGate(letter.to);

  const logId = await recordLetter({
    kind: letter.kind,
    recipient: letter.to,
    subject: letter.subject,
    state: gate.allowed ? "queued" : "blocked",
    reason: gate.allowed ? null : gate.reason
  });

  if (!gate.allowed) return;

  const { html, text } = renderLetter(letter);
  await enqueue(QUEUE.sendEmail, {
    to: letter.to,
    subject: letter.subject,
    html,
    text,
    unsubscribeToken: letter.unsubscribeToken,
    logId: logId ?? undefined
  });
}

/** The actual delivery. Called from the worker only. */
export async function deliver(job: SendEmailJob): Promise<void> {
  // Asked a second time, and not out of caution: a queue holds letters written before the
  // switch was thrown, and "sending is off" has to mean the ones already in it as well.
  const gate = await mailGate(job.to);
  if (!gate.allowed) {
    await settleLetter(job.logId, "blocked", gate.reason);
    return;
  }

  const config = env();

  try {
    await mailer().sendMail({
      from: { name: config.MAIL_FROM_NAME, address: config.MAIL_FROM_ADDRESS },
      to: job.to,
      subject: job.subject,
      html: job.html,
      text: job.text,
      headers: job.unsubscribeToken
        ? { "List-Unsubscribe": `<${appUrl()}/unsubscribe/${job.unsubscribeToken}>` }
        : undefined
    });
  } catch (error) {
    // The words of the mail server itself, not ours: "550 mailbox unavailable" is the whole
    // answer to why nothing arrived, and paraphrasing it would lose it.
    await settleLetter(job.logId, "failed", error instanceof Error ? error.message : String(error));
    throw error;
  }

  await settleLetter(job.logId, "sent");
}
