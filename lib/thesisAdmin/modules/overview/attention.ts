import type { AttentionPanelResult } from "@/lib/services/admin-attention-panel";

const modulePath = /^[a-z_]+$/;

// thesis links to module pages by name, so /admin/projects?flagged=1 becomes projects?flagged=1
export function moduleHref(href: string): string {
  const [path = "", query] = href.replace(/^\/admin\/?/, "").split("?");
  const segment = (path.split("/")[0] ?? "").replace(/-/g, "_");
  const name = modulePath.test(segment) ? segment : "overview";
  return query ? `${name}?${query}` : name;
}

export function attentionEntries(result: AttentionPanelResult) {
  return result.findings.map((finding) => ({
    key: finding.id,
    label: finding.label,
    count: finding.count,
    since: null,
    severity: finding.severity,
    href: moduleHref(finding.href),
  }));
}
