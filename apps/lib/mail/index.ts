import nodemailer, { type Transporter } from "nodemailer";
import { appUrl, env } from "../env";
import { enqueue, QUEUE } from "../queue";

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

/** Puts a letter on the queue. The worker does the sending. */
export async function sendLetter(letter: Letter): Promise<void> {
  const { html, text } = renderLetter(letter);
  await enqueue(QUEUE.sendEmail, {
    to: letter.to,
    subject: letter.subject,
    html,
    text,
    unsubscribeToken: letter.unsubscribeToken
  });
}

/** The actual delivery. Called from the worker only. */
export async function deliver(job: {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeToken?: string;
}): Promise<void> {
  const config = env();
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
}
