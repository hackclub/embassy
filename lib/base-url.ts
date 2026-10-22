export function getBaseUrl(origin?: string): string {
  const envUrl = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL;
  if (envUrl) {
    try {
      return new URL(envUrl).origin;
    } catch {
    }
  }
  if (origin) {
    try {
      return new URL(origin).origin;
    } catch {
    }
  }
  return "http://localhost:3000";
}
