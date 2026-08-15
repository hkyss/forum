/**
 * The allowlist of recipients. An empty list lets everyone through: a forum that never fills
 * it behaves as if the list were not there at all, which is what makes it safe to ship on by
 * default.
 *
 * An entry is either a whole address — `someone@example.com` — or a domain written with the
 * at sign in front of it: `@example.com` lets the whole team through without listing everyone.
 */
export function addressAllowed(address: string, allowlist: readonly string[]): boolean {
  if (allowlist.length === 0) return true;

  const target = address.trim().toLowerCase();
  const at = target.lastIndexOf("@");
  const domain = at === -1 ? "" : target.slice(at);

  return allowlist.some((raw) => {
    const entry = raw.trim().toLowerCase();
    if (!entry) return false;
    return entry.startsWith("@") ? entry === domain : entry === target;
  });
}
