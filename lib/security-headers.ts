interface CspOrigins {
  imageUrl?: string;
  sentryDsn?: string;
  analyticsScriptUrl?: string;
}

function httpsOrigin(value: string | undefined, allowPublicKey = false): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.password || (!allowPublicKey && url.username)) return;
    if (!/^[a-z0-9.-]+$/i.test(url.hostname)) return;
    return url.origin;
  } catch {
    return;
  }
}

export function contentSecurityPolicy(nonce: string, isDev: boolean, origins: CspOrigins = {}): string {
  const imageOrigin = httpsOrigin(origins.imageUrl);
  const sentryOrigin = httpsOrigin(origins.sentryDsn, true);
  const analyticsOrigin = httpsOrigin(origins.analyticsScriptUrl);
  // Cloudflare injects a nonce-less same-origin email script; strict-dynamic ignores 'self'.
  return `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""};
    script-src-elem 'self' 'nonce-${nonce}'${analyticsOrigin ? ` ${analyticsOrigin}` : ""};
    style-src 'self' 'unsafe-inline';
    img-src 'self' blob: data: https://*.hackclub.com https://*.hackclub-assets.com https://avatars.githubusercontent.com https://lh3.googleusercontent.com https://authjs.dev https://emoji.slack-edge.com${imageOrigin ? ` ${imageOrigin}` : ""};
    connect-src 'self'${sentryOrigin ? ` ${sentryOrigin}` : ""}${analyticsOrigin ? ` ${analyticsOrigin}` : ""}${isDev ? " ws: wss:" : ""};
    font-src 'self';
    object-src 'none';
    base-uri 'self';
    form-action 'self' https://auth.hackclub.com;
    frame-ancestors 'none';
  `.replace(/\s{2,}/g, " ").trim();
}
