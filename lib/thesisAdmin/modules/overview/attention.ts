import type {
  AttentionFinding,
  AttentionPanelResult,
} from "@/lib/services/admin-attention-panel";
import { projectToolsHref } from "@/lib/services/attentionHours";

const modulePath = /^[a-z_]+$/;

// thesis links to module pages by name, so /admin/projects?flagged=1 becomes projects?flagged=1
export function moduleHref(href: string): string {
  const [path = "", query] = href.replace(/^\/admin\/?/, "").split("?");
  const segment = (path.split("/")[0] ?? "").replace(/-/g, "_");
  const name = modulePath.test(segment) ? segment : "overview";
  return query ? `${name}?${query}` : name;
}

// thesis shows only the label and can't link to embassy's own pages
function moduleLabel({ label, href, since }: AttentionFinding): string {
  if (href !== projectToolsHref) return label;
  const oldest = since ? `, oldest ${since.slice(0, 10)})` : ")";
  return `${label.replace(/\)$/, oldest)}: Embassy, Admin, Project tools`;
}

export function attentionEntries(result: AttentionPanelResult) {
  return result.findings.map((finding) => ({
    key: finding.id,
    label: moduleLabel(finding),
    count: finding.count,
    since: finding.since ?? null,
    severity: finding.severity,
    href: moduleHref(finding.href),
  }));
}
