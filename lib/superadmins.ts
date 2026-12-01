// kept apart from lib/org so cron scripts can read it without loading next-auth.
const superadminEmails = (process.env.SUPERADMIN_EMAILS ?? "")
  .split(",")
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);

export function superadminEmailList(): readonly string[] {
  return superadminEmails;
}

export function isSuperadminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return superadminEmails.includes(email.toLowerCase().trim());
}
