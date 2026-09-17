// Browser/server-safe, side-effect-free final telemetry boundary. Prefer losing
// request detail to exporting bearer links or arbitrary form/JSON payloads.
const REDACTED = "[REDACTED]";
const sensitiveKey = /email|address|token|secret|password|passwd|authorization|cookie|api.?key|phone|postal|zip|date.?of.?birth|birthday|emergency.?contact|photo|recipient.?name|username|full.?name|first.?name|last.?name|^name$|^city$|country|state.?province|payload|body|query|fragment|search.?params|arguments|^args$|statement|parameters|^form$|^vars$|context.?line|pre.?context|post.?context|forwarded|real.?ip|ip.?address/i;

function decode(value: string): string {
  // Decode nested/percent-encoded route names and separators before matching.
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(value);
      if (next === value) break;
      value = next;
    } catch {
      // Malformed escapes are not a reason to pass a raw credential through.
      return REDACTED;
    }
  }
  return value.includes("%") ? REDACTED : value;
}

export function redactTelemetryUrl(value: string): string {
  const decoded = decode(value).replace(/\\/g, "/");
  try {
    const absolute = /^[a-z][a-z\d+.-]*:\/\//i.test(decoded);
    const networkRelative = decoded.startsWith("//");
    const url = new URL(decoded, "https://telemetry.invalid");
    if (!["http:", "https:"].includes(url.protocol)) return REDACTED;
    const path = url.pathname
      .replace(/\/(recipient|track)\/[^/]*(?:\/.*)?/gi, "/$1/[REDACTED]")
      .replace(/[\w.+-]+@[\w.-]+/g, REDACTED)
      .replace(/\b[a-f\d]{64}\b/gi, REDACTED)
      .replace(/\bwom_[\w-]+/gi, REDACTED);
    // Rebuild from host rather than href/origin input: username and password can
    // never survive, including percent-encoded URL userinfo. Drop query/hash.
    return `${absolute ? `${url.protocol}//${url.host}` : networkRelative ? `//${url.host}` : ""}${path}`;
  } catch {
    return REDACTED;
  }
}

function redactText(value: string): string {
  const text = decode(value);
  // Opaque JSON/form bodies in messages cannot reliably be field-scrubbed.
  if (/^\s*[\[{]/.test(text) || /(?:token|password|secret|code|email|name)\s*[=:]/i.test(text)) return REDACTED;
  return text
    .replace(/(?:[a-z][a-z\d+.-]*:\/\/|\/\/)[^\s<>"']+/gi, redactTelemetryUrl)
    .replace(/\/(?:recipient|track)\/[^\s<>"']+/gi, redactTelemetryUrl)
    .replace(/\/[^\s<>"'?]*[?#][^\s<>"']+/g, redactTelemetryUrl)
    .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi, REDACTED)
    .replace(/[\w.+-]+@[\w.-]+/g, REDACTED)
    .replace(/\bwom_[\w-]+/gi, REDACTED)
    .replace(/\b[a-f\d]{64}\b/gi, REDACTED)
    .replace(/\b[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\b/gi, REDACTED);
}

export function redactTelemetry<T>(input: T): T {
  const ancestors = new WeakSet<object>();
  function visit(value: unknown, key = "", parentKey = "", depth = 0): unknown {
    if (depth > 20) return REDACTED;
    if (sensitiveKey.test(key) || (parentKey === "request" && key === "data")) return REDACTED;
    // Headers can contain custom credentials under arbitrary names. Keep none.
    if (key.toLowerCase() === "headers") return {};
    if (typeof value === "string") {
      if (/url|uri|^from$|^to$|^filename$|^abs_path$|^path$/i.test(key)) return redactTelemetryUrl(value);
      return redactText(value);
    }
    if (!value || typeof value !== "object") return value;
    if (ancestors.has(value)) return REDACTED;
    ancestors.add(value);
    try {
      if (Array.isArray(value)) return value.map((item) => visit(item, "", key, depth + 1));
      const result: Record<string, unknown> = {};
      for (const [childKey, child] of Object.entries(value)) {
        if (key === "user" && !["id", "role"].includes(childKey)) continue;
        // Avoid prototype setters while copying untrusted payload keys.
        Object.defineProperty(result, childKey, {
          value: visit(child, childKey, key, depth + 1), enumerable: true, writable: true, configurable: true,
        });
      }
      return result;
    } finally {
      ancestors.delete(value);
    }
  }
  return visit(input) as T;
}
