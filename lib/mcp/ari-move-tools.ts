import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { auditLog } from "@/lib/audit";
import { moveAriPendingToThesis } from "@/lib/review-move";
import { isSuperadminActor, requireMcpScope, toolResult } from "./shared";
import type { McpActor } from "./shared";
import { assertWriteAllowed } from "./write-guards";

export function registerAriMoveTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:write");

  server.registerTool(
    "move_ari_pending_to_thesis",
    {
      description:
        "Move submissions still waiting for review in Ari over to Thesis. Dry run unless apply is true: a dry run only lists what would move. " +
        "Each row is checked live in Ari first and skipped if a reviewer already decided it, it was credited, it belongs to a team member, or its project is flagged. Superadmin only.",
      inputSchema: z.object({
        apply: z.boolean().optional(),
        limit: z.number().int().min(1).max(200).optional(),
        ids: z.array(z.string().min(1)).max(200).optional(),
      }),
    },
    async ({ apply, limit, ids }) => {
      if (!isSuperadminActor(actor)) {
        throw new Error("Only superadmins can move submissions to Thesis.");
      }
      if (apply === true) await assertWriteAllowed(actor.tokenId);

      const result = await moveAriPendingToThesis({
        apply: apply === true,
        limit,
        ids,
      });
      if (!result.ok) throw new Error(result.error);

      if (result.apply) {
        await auditLog({
          entityType: "Submission",
          entityId: "ari-move",
          action: "SUBMISSIONS_MOVED_TO_THESIS",
          actor: actor.userId,
          actorType: "ADMIN",
          afterValue: { counts: result.counts, rows: result.rows, via: "mcp" },
          description: `Moved Ari-pending submissions to Thesis: ${JSON.stringify(result.counts)}`,
        });
      }

      return toolResult({
        apply: result.apply,
        counts: result.counts,
        rows: result.rows,
      });
    },
  );
}
