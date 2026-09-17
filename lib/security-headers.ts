interface CspOrigins {
  imageUrl?: string;
  sentryDsn?: string;
}

function httpsOrigin(value: string | undefined, allowPublicKey = false): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.password || (!allowPublicKey && url.username)) return;
    // URL accepts characters (e.g. semicolons) that are CSP directive delimiters.
    // Only return a serialized HTTPS host, never paths, credentials or raw input.
    if (!/^[a-z0-9.-]+$/i.test(url.hostname)) return;
    return url.origin;
  } catch {
    return;
  }
}

// Report-only rollout: scripts use per-request nonces; styles deliberately keep
// unsafe-inline for motion, Base UI positioning and existing React style props.
// Do not combine a style nonce with unsafe-inline: browsers ignore the latter.
export function contentSecurityPolicy(nonce: string, isDev: boolean, origins: CspOrigins = {}): string {
  const imageOrigin = httpsOrigin(origins.imageUrl);
  const sentryOrigin = httpsOrigin(origins.sentryDsn, true);
  return `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""};
    style-src 'self' 'unsafe-inline';
    img-src 'self' blob: data: https://*.hackclub.com https://*.hackclub-assets.com https://avatars.githubusercontent.com https://lh3.googleusercontent.com${imageOrigin ? ` ${imageOrigin}` : ""};
    connect-src 'self'${sentryOrigin ? ` ${sentryOrigin}` : ""}${isDev ? " ws: wss:" : ""};
    font-src 'self';
    object-src 'none';
    base-uri 'self';
    form-action 'self';
    frame-ancestors 'none';
  `.replace(/\s{2,}/g, " ").trim();
}
