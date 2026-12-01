const localHosts = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
  "0.0.0.0",
]);

export function isLocalBaseUrl(url: string): boolean {
  try {
    return localHosts.has(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
}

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
