/**
 * Everything about invites that both sides need to know: the sign-up form
 * normalises typing in the browser, the server compares against the same shape,
 * and both name refusals with the same words. The module has no imports on
 * purpose — anything it pulled in would follow it into the browser bundle.
 */

/**
 * No zero, one, I, O or L: a code gets dictated aloud and copied off a screen,
 * and "zero or the letter O" is the mistake that follows.
 */
export const INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const INVITE_GROUPS = 3;
export const INVITE_GROUP_SIZE = 4;

/** More than a hundred at once is not an invite, it is open registration. */
export const INVITE_MAX_USES = 100;

/**
 * Why an invite was refused. The domain returns the name of the reason and the
 * interface translates it: the same refusal reaches a form, an API client and
 * an error thrown out of the sign-up endpoint, and only one of the three reads
 * a message catalogue.
 */
export const INVITE_REFUSALS = [
  "signInRequired",
  "verifyEmail",
  "muted",
  "staffOnly",
  "quotaSpent",
  "invalidInput",
  "invalidEmail",
  "alreadyMember",
  "generateFailed",
  "notFound",
  "notYours",
  "alreadyRevoked",
  "noEmail",
  "notActive",
  "tooManyLetters",
  "codeMissing",
  "codeUnknown",
  "codeRevoked",
  "codeExpired",
  "codeOtherEmail",
  "codeUsed"
] as const;

export type InviteRefusal = (typeof INVITE_REFUSALS)[number];

export function isInviteRefusal(value: unknown): value is InviteRefusal {
  return typeof value === "string" && (INVITE_REFUSALS as readonly string[]).includes(value);
}

/**
 * A code travels through letters, messengers and the clipboard, so it arrives
 * lowercased, spaced or stripped of its dashes. One shape is compared.
 */
export function normalizeInviteCode(raw: string): string {
  const letters = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, INVITE_GROUPS * INVITE_GROUP_SIZE);

  const groups: string[] = [];
  for (let at = 0; at < letters.length; at += INVITE_GROUP_SIZE) {
    groups.push(letters.slice(at, at + INVITE_GROUP_SIZE));
  }
  return groups.join("-");
}
