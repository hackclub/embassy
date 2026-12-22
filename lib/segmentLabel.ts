const knownLabels: Record<string, string> = {
  admin: "Admin",
  dashboard: "Dashboard",
  orders: "Passport orders",
  shop: "Shop",
  submissions: "Submissions",
  yswses: "YSWSes",
  users: "Users & roles",
  slack: "Slack DMs",
  edit: "Edit",
  state: "Update state",
  mcp: "MCP",
  "create-order": "Create passport order",
  profileTags: "Badges",
  ledger: "Ledger",
};

export function segmentLabel(segment: string): string {
  const known = knownLabels[segment];
  if (known) return known;
  const words = segment
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .trim()
    .toLowerCase();
  if (!words) return segment;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
