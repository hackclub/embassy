/**
 * HTML escaping for interpolated values.
 *
 * Identical to the local `esc` in `lib/services/email.service.ts`, which is left
 * alone here; that copy should delegate to this module the next time the file is
 * edited, so there is one place to audit for "did we escape it?".
 *
 * Escaping is what stops a value like `Ada<img src=x onerror=...>` from becoming
 * markup in an email body, where there is no sanitiser downstream.
 */
export function escHtml(value: string | null | undefined): string {
  return (value ?? "")
    .toString()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
