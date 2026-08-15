/**
 * Everything about invites that both sides need to know: the sign-up form
 * normalises typing in the browser and the server compares against the same
 * shape. The module has no imports on purpose — anything it pulled in would
 * follow it into the browser bundle.
 *
 * Refusals are not here. They are named in lib/errors like every other refusal
 * on the forum, and worded from the same catalogue.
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
