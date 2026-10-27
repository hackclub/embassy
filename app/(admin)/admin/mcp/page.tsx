import { hasRole } from "@/lib/org";
import { requireAdminPage } from "@/lib/guards";
import { listMcpTokens } from "@/lib/mcp/token-service";
import PageHeader from "@/components/console/page-header";
import McpSetupPanel from "./McpSetupPanel";
import McpTokenPanel from "./McpTokenPanel";

export const dynamic = "force-dynamic";

export default async function AdminMcpPage() {
  const user = await requireAdminPage();
  const tokens = await listMcpTokens(user);

  return (
    <div className="space-y-8">
      <PageHeader
        title="MCP"
        description="Admin-only personal access tokens for connecting AI tools to the admin console."
      />

      <McpSetupPanel />

      <McpTokenPanel
        isSuperadmin={hasRole(user.role, "SUPERADMIN")}
        tokens={tokens.map((token) => ({
          id: token.id,
          name: token.name,
          tokenDisplay: token.tokenDisplay,
          scopes: token.scopes,
          expiresAt: token.expiresAt ? token.expiresAt.toISOString() : null,
          lastUsedAt: token.lastUsedAt ? token.lastUsedAt.toISOString() : null,
          revokedAt: token.revokedAt ? token.revokedAt.toISOString() : null,
          createdAt: token.createdAt.toISOString(),
          owner: {
            displayName: token.user.displayName,
            email: token.user.email,
          },
        }))}
      />
    </div>
  );
}
