import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { auditLog } from "@/lib/audit";
import { judgeDoubleDip } from "@/lib/double-dip-new-hours";
import { findForeignDoubleDips } from "@/lib/double-dip-foreign";
import { prisma } from "@/lib/prisma";
import {
  isDoubleDipRejection,
  SettleApprovedError,
  settleApproved,
} from "@/lib/services/settleApproved.service";
import { isSuperadminActor, requireMcpScope, toolResult } from "./shared";
import type { McpActor } from "./shared";
import { assertWriteAllowed } from "./write-guards";

export function registerReinstateTools(
  server: McpServer,
  actor: McpActor,
): void {
  requireMcpScope(actor, "admin:write");

  server.registerTool(
    "reinstate_double_dip_submission",
    {
      description:
        "Reinstate a submission that was rejected as a double-dip under the old rule, when the project has since been judged allowed (enough new tracked time since the other YSWS approval). " +
        "Refused, with nothing changed, unless the submission is REJECTED with no credits, its reason starts with Double-dip:, Ari approved it, and the double-dip check now passes. " +
        "Settles the credits from Ari's approved hours and pushes to Unified. Superadmin only.",
      inputSchema: z.object({ submissionId: z.string().min(1) }),
    },
    async ({ submissionId }) => {
      await assertWriteAllowed(actor.tokenId);
      if (!isSuperadminActor(actor)) {
        throw new Error(
          "Only superadmins can reinstate double-dip rejections.",
        );
      }

      const submission = await prisma.submission.findUnique({
        where: { id: submissionId },
        select: {
          id: true,
          userId: true,
          title: true,
          status: true,
          creditsAwarded: true,
          reviewReason: true,
          ariPhase: true,
          ariDecision: true,
          projectId: true,
          hackatimeSourceProjects: true,
          unifiedAirtableRecordId: true,
          unifiedSentAt: true,
          shippedDemoUrl: true,
          countedShipIds: true,
          project: { select: { githubUrl: true, demoUrl: true } },
        },
      });
      if (!submission) throw new Error("Submission not found.");
      if (
        !isDoubleDipRejection(submission) ||
        submission.ariPhase !== "reviewed" ||
        submission.ariDecision !== "approved"
      ) {
        throw new Error(
          "Refused: this is not an Ari-approved submission rejected as a double-dip without credits.",
        );
      }

      const foreignDips = await findForeignDoubleDips(submission);
      if (foreignDips.length === 0) {
        throw new Error(
          "Refused: no double-dip match remains for this project.",
        );
      }
      const verdict = await judgeDoubleDip(submission, foreignDips);
      if (!verdict.allowed) throw new Error(`Refused: ${verdict.error}`);

      let settled;
      try {
        settled = await settleApproved({
          submissionId,
          validZine: false,
          allowDoubleDipReinstate: true,
          actor: { id: actor.userId, actorType: "ADMIN" },
        });
      } catch (error) {
        if (error instanceof SettleApprovedError)
          throw new Error(error.message);
        throw error;
      }
      if (settled.already) {
        throw new Error(
          "Refused: the submission was already settled by something else.",
        );
      }

      await auditLog({
        entityType: "Submission",
        entityId: submissionId,
        action: "SUBMISSION_DOUBLE_DIP_REINSTATED",
        actor: actor.userId,
        actorType: "ADMIN",
        beforeValue: {
          status: submission.status,
          creditsAwarded: submission.creditsAwarded,
        },
        afterValue: {
          status: "ACCEPTED",
          creditsAwarded: settled.credits,
          newHours: verdict.newHours,
          since: verdict.since,
          via: "mcp",
        },
        description: `Reinstated double-dip rejection for submission "${submission.title}"`,
      });

      return toolResult({
        submissionId,
        newHours: verdict.newHours,
        since: verdict.since,
        credits: settled.credits,
        unified: settled.unified,
      });
    },
  );
}
