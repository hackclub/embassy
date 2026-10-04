/**
 * Email masking for pages that have no session to gate on.
 *
 * Recipient PII elsewhere in the app is gated by `hasPIIAccess(role)` +
 * `redactForRole` from `@/lib/org`, applied at the query so the raw value never
 * reaches the browser. `/track/<token>` cannot use that: it is a public
 * bearer-token URL with no session and no user role, so it needs a mask rather
 * than an authorisation check. This is the only place `maskEmail` belongs.
 *
 * Note the asymmetry with `redactForRole`, which renders the literal string
 * "withheld": masking is the weaker, context-free fallback, so it must not be
 * used as a substitute for the role check on any authed page.
 */

/**
 * "jane.doe@example.com" -> "j***@example.com". The domain is kept because it
 * is how a recipient tells a school address from a personal one; the local
 * part is cut to its first character.
 */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  // Not an address we can partially hide. Return null rather than echo it, or
  // something that looks masked but is not.
  if (at <= 0) return null;
  return `${email[0]}***${email.slice(at)}`;
}