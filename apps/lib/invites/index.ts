import { randomInt } from "node:crypto";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { invite, inviteRedemption, user } from "../db/schema";
import { appUrl } from "../env";
import { consumeRate } from "../forum/antispam";
import { sendLetter } from "../mail";
import { audit } from "../moderation/audit";
import { getSettings } from "../settings";
import {
  INVITE_ALPHABET,
  INVITE_GROUPS,
  INVITE_GROUP_SIZE,
  INVITE_MAX_USES,
  normalizeInviteCode
} from "./code";
import { err, type ForumError, type ForumErrorKey } from "../errors";
import type { Viewer } from "../permissions";

/**
 * Invites: who brings whom into a closed forum. A code is checked and spent
 * here rather than in the sign-up form, because sign-up can be reached without
 * the form — by posting straight to /sign-up/email (see lib/auth).
 *
 * The module deliberately imports nothing from lib/permissions by value: the
 * Better Auth configuration calls it, and that sits below permissions in the
 * stack. The three states in which a member cannot act are repeated by hand
 * here — there are only three of them.
 */

export { INVITE_MAX_USES, normalizeInviteCode } from "./code";

export type InviteResult<T> = { ok: true; value: T } | { ok: false; error: ForumError };

export type InviteState = "active" | "used" | "expired" | "revoked";

export type InviteView = {
  id: string;
  code: string;
  url: string;
  /** An addressed invite is only accepted from this mailbox. */
  email: string | null;
  usesLeft: number;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  createdBy: { id: string; username: string; name: string } | null;
  state: InviteState;
  /** Who has already arrived on this code. */
  redeemedBy: { id: string; username: string; name: string }[];
};

export type InviteInput = {
  email?: string | null;
  uses?: number;
  expiresInDays?: number;
};

/** randomInt rather than Math.random: the code is a key to a closed forum. */
export function generateInviteCode(): string {
  const groups: string[] = [];
  for (let group = 0; group < INVITE_GROUPS; group += 1) {
    let chunk = "";
    for (let position = 0; position < INVITE_GROUP_SIZE; position += 1) {
      chunk += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
    }
    groups.push(chunk);
  }
  return groups.join("-");
}

export function inviteLink(code: string): string {
  return `${appUrl()}/sign-up?invite=${encodeURIComponent(code)}`;
}

export function inviteState(row: {
  usesLeft: number;
  expiresAt: Date | null;
  revokedAt: Date | null;
}): InviteState {
  if (row.revokedAt) return "revoked";
  if (row.usesLeft <= 0) return "used";
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return "expired";
  return "active";
}

/**
 * "The code still works": uses left, not revoked, not expired. The quota and
 * the redemption ask the same question, so they ask it in one expression.
 */
function liveInvite() {
  return and(
    sql`${invite.usesLeft} > 0`,
    sql`${invite.revokedAt} is null`,
    sql`(${invite.expiresAt} is null or ${invite.expiresAt} > now())`
  );
}

export type InviteAllowance =
  { allowed: true; left: number | null } | { allowed: false; reason: ForumError };

/**
 * Whether this member may bring in one more. `left: null` means uncounted:
 * moderators and admins have no quota, opening the forum to people is their job.
 */
export async function inviteAllowance(viewer: Viewer): Promise<InviteAllowance> {
  const person = viewer.user;
  if (!person || viewer.role === "guest") {
    return { allowed: false, reason: err("signInRequired") };
  }
  if (!person.emailVerified) {
    return { allowed: false, reason: err("invitesNeedVerifiedEmail") };
  }
  if (person.mutedUntil && person.mutedUntil.getTime() > Date.now()) {
    return { allowed: false, reason: err("noInvitesWhileMuted") };
  }

  if (viewer.role === "moderator" || viewer.role === "admin") {
    return { allowed: true, left: null };
  }

  const settings = await getSettings();
  if (settings.memberInviteQuota === 0) {
    return { allowed: false, reason: err("invitesAreStaffOnly") };
  }

  const [live] = await db
    .select({ value: count() })
    .from(invite)
    .where(and(eq(invite.createdById, person.id), liveInvite()));

  const left = settings.memberInviteQuota - (live?.value ?? 0);
  return left > 0 ? { allowed: true, left } : { allowed: false, reason: err("inviteQuotaSpent") };
}

export async function createInvite(
  viewer: Viewer,
  input: InviteInput
): Promise<InviteResult<{ id: string; code: string; url: string; expiresAt: Date }>> {
  const person = viewer.user;
  const allowance = await inviteAllowance(viewer);
  if (!allowance.allowed) return { ok: false, error: allowance.reason };
  if (!person) return { ok: false, error: err("signInRequired") };

  const settings = await getSettings();
  const staff = viewer.role === "moderator" || viewer.role === "admin";

  // A member invites one particular person; a multi-use code is an instrument
  // of the staff, who open the forum to a whole group at once.
  const uses = staff ? Math.min(Math.max(input.uses ?? 1, 1), INVITE_MAX_USES) : 1;

  const days = Math.min(Math.max(input.expiresInDays ?? settings.inviteExpiryDays, 1), 365);
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const email = input.email?.trim().toLowerCase() || null;
  if (email) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return { ok: false, error: err("invalidEmail") };
    }

    const [existing] = await db
      .select({ id: user.id })
      .from(user)
      .where(sql`lower(${user.email}) = ${email}`)
      .limit(1);
    if (existing) return { ok: false, error: err("alreadyMember") };
  }

  // The code is unique by index, so the rarest of collisions is not an error
  // but a reason to take the next one.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateInviteCode();
    const [row] = await db
      .insert(invite)
      .values({ code, createdById: person.id, email, usesLeft: uses, expiresAt })
      .onConflictDoNothing({ target: invite.code })
      .returning({ id: invite.id, code: invite.code });

    if (!row) continue;

    if (staff) {
      await audit(db, {
        actorId: person.id,
        action: "invite.create",
        targetType: "invite",
        targetId: row.id,
        metadata: { email, uses, expiresAt: expiresAt.toISOString() }
      });
    }

    return {
      ok: true,
      value: { id: row.id, code: row.code, url: inviteLink(row.code), expiresAt }
    };
  }

  return { ok: false, error: err("inviteCodeGenerationFailed") };
}

/**
 * Revoking kills the code but keeps the row: people may already have arrived on
 * it, and who-brought-whom outlives the revocation.
 */
export async function revokeInvite(
  viewer: Viewer,
  id: string
): Promise<InviteResult<{ id: string }>> {
  const person = viewer.user;
  if (!person || viewer.role === "guest") return { ok: false, error: err("signInRequired") };

  const [row] = await db.select().from(invite).where(eq(invite.id, id)).limit(1);
  if (!row) return { ok: false, error: err("inviteNotFound") };

  const mine = row.createdById === person.id;
  if (!mine && viewer.role !== "admin") return { ok: false, error: err("inviteNotYours") };
  if (row.revokedAt) return { ok: false, error: err("inviteAlreadyRevoked") };

  await db.update(invite).set({ revokedAt: new Date() }).where(eq(invite.id, id));

  if (!mine) {
    await audit(db, {
      actorId: person.id,
      action: "invite.revoke",
      targetType: "invite",
      targetId: id,
      metadata: { code: row.code, createdById: row.createdById }
    });
  }

  return { ok: true, value: { id } };
}

/**
 * Sends the letter again — the first one gets lost in spam often enough that
 * the alternative is issuing a second code for the same person.
 */
export async function resendInvite(
  viewer: Viewer,
  id: string
): Promise<InviteResult<{ email: string }>> {
  const person = viewer.user;
  if (!person || viewer.role === "guest") return { ok: false, error: err("signInRequired") };

  const [row] = await db.select().from(invite).where(eq(invite.id, id)).limit(1);
  if (!row) return { ok: false, error: err("inviteNotFound") };
  if (row.createdById !== person.id && viewer.role !== "admin") {
    return { ok: false, error: err("inviteNotYours") };
  }
  if (!row.email) return { ok: false, error: err("inviteHasNoEmail") };
  if (inviteState(row) !== "active") return { ok: false, error: err("inviteNotActive") };

  // Letters go to people who never asked for them, so the second one is
  // rationed even though the first was not.
  const within = await consumeRate(`invite:letter:${person.id}`, 10, 3600);
  if (!within) return { ok: false, error: err("tooManyInviteLetters") };

  await sendInviteLetter({
    to: row.email,
    code: row.code,
    invitedBy: person.name,
    expiresAt: row.expiresAt
  });

  return { ok: true, value: { email: row.email } };
}

/** One member's invites, or the whole forum's — the admin sees everything. */
export async function listInvites(options: { createdById?: string } = {}): Promise<InviteView[]> {
  const rows = await db
    .select({
      id: invite.id,
      code: invite.code,
      email: invite.email,
      usesLeft: invite.usesLeft,
      expiresAt: invite.expiresAt,
      revokedAt: invite.revokedAt,
      createdAt: invite.createdAt,
      creatorId: user.id,
      creatorUsername: user.username,
      creatorName: user.name
    })
    .from(invite)
    .leftJoin(user, eq(user.id, invite.createdById))
    .where(options.createdById ? eq(invite.createdById, options.createdById) : undefined)
    .orderBy(desc(invite.createdAt))
    .limit(200);

  if (rows.length === 0) return [];

  const redemptions = await db
    .select({
      inviteId: inviteRedemption.inviteId,
      id: user.id,
      username: user.username,
      name: user.name
    })
    .from(inviteRedemption)
    .innerJoin(user, eq(user.id, inviteRedemption.userId))
    .where(
      inArray(
        inviteRedemption.inviteId,
        rows.map((row) => row.id)
      )
    );

  const byInvite = new Map<string, InviteView["redeemedBy"]>();
  for (const row of redemptions) {
    const list = byInvite.get(row.inviteId) ?? [];
    list.push({ id: row.id, username: row.username, name: row.name });
    byInvite.set(row.inviteId, list);
  }

  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    url: inviteLink(row.code),
    email: row.email,
    usesLeft: row.usesLeft,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    // The issuer may have deleted themselves — the invite outlives them, as does everything
    // else they did on the forum.
    createdBy:
      row.creatorId && row.creatorUsername
        ? {
            id: row.creatorId,
            username: row.creatorUsername,
            name: row.creatorName ?? row.creatorUsername
          }
        : null,
    state: inviteState(row),
    redeemedBy: byInvite.get(row.id) ?? []
  }));
}

export type InviteClaim = { ok: true; id: string; code: string } | { ok: false; error: ForumError };

/**
 * Checks the code and takes one use in the same statement. In the same one on
 * purpose: two people racing for the last seat would otherwise both get in.
 */
export async function claimInvite(rawCode: string, email: string): Promise<InviteClaim> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return { ok: false, error: err("inviteCodeMissing") };

  const address = email.trim().toLowerCase();

  const [claimed] = await db
    .update(invite)
    .set({ usesLeft: sql`${invite.usesLeft} - 1` })
    .where(
      and(
        eq(invite.code, code),
        liveInvite(),
        sql`(${invite.email} is null or lower(${invite.email}) = ${address})`
      )
    )
    .returning({ id: invite.id, code: invite.code });

  if (claimed) return { ok: true, id: claimed.id, code: claimed.code };

  return { ok: false, error: err(await refusalFor(code, address)) };
}

/** Why the code did not fit. A separate query, needed only on the refusal path. */
async function refusalFor(code: string, address: string): Promise<ForumErrorKey> {
  const [row] = await db.select().from(invite).where(eq(invite.code, code)).limit(1);
  if (!row) return "inviteCodeUnknown";
  if (row.revokedAt) return "inviteCodeRevoked";
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return "inviteCodeExpired";
  if (row.email && row.email.toLowerCase() !== address) return "inviteCodeOtherEmail";
  return "inviteCodeUsed";
}

/** Gives a taken seat back when the member was never created after all. */
export async function releaseInvite(id: string): Promise<void> {
  await db
    .update(invite)
    .set({ usesLeft: sql`${invite.usesLeft} + 1` })
    .where(eq(invite.id, id));
}

/**
 * Who arrived on the code. Found by the code rather than by id: between the
 * check and this record the member is created by someone else's hands, and
 * there is nowhere to carry an id across. Repeating the pair changes nothing.
 */
export async function recordRedemption(rawCode: string, userId: string): Promise<void> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return;

  const [row] = await db
    .select({ id: invite.id })
    .from(invite)
    .where(eq(invite.code, code))
    .limit(1);
  if (!row) return;

  await db.insert(inviteRedemption).values({ inviteId: row.id, userId }).onConflictDoNothing();
}

/**
 * The letter is the only part of an invite written in a language: it goes to
 * someone who has no profile yet, so it speaks the forum's default locale.
 */
export async function sendInviteLetter(input: {
  to: string;
  code: string;
  invitedBy: string;
  expiresAt: Date | null;
}): Promise<void> {
  const settings = await getSettings();
  const russian = settings.defaultLocale === "ru";

  const subject = russian
    ? `${input.invitedBy} зовёт вас на «${settings.forumName}»`
    : `${input.invitedBy} invites you to ${settings.forumName}`;

  const body = russian
    ? `${settings.forumName} — ${settings.forumDescription}\n\n` +
      "Форум закрытый: без приглашения на нём не зарегистрироваться. " +
      `Ваш код — ${input.code}. По кнопке ниже он подставится в форму сам.`
    : `${settings.forumName} — ${settings.forumDescription}\n\n` +
      "The forum is closed: there is no signing up without an invite. " +
      `Your code is ${input.code}. The button below fills it in for you.`;

  await sendLetter({
    kind: "invite",
    to: input.to,
    subject,
    body,
    action: {
      label: russian ? "Принять приглашение" : "Accept the invite",
      url: inviteLink(input.code)
    },
    footnote: input.expiresAt
      ? russian
        ? `Код действует до ${input.expiresAt.toLocaleDateString("ru")}.`
        : `The code works until ${input.expiresAt.toLocaleDateString("en")}.`
      : undefined
  });
}
