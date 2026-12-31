import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { auditLog } from "@/lib/audit";
import { judgeDoubleDip } from "@/lib/double-dip-new-hours";
import { loadYswsEntries } from "@/lib/double-dip";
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
        "Reinstate a submission that was rejected as a double-dip but is allowed: either it has enough new tracked time since the other YSWS approval, or the match was wrong and no longer exists. " +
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

      // an unreachable list also gives no matches, which must not pass as a cleared one
      if ((await loadYswsEntries()).length === 0) {
        throw new Error("Refused: the list of approved YSWS projects could not be read.");
      }
      const foreignDips = await findForeignDoubleDips(submission);
      const verdict = foreignDips.length > 0 ? await judgeDoubleDip(submission, foreignDips) : null;
      if (verdict && !verdict.allowed) throw new Error(`Refused: ${verdict.error}`);
      const newHours = verdict?.newHours ?? null;
      const since = verdict?.since ?? null;

      // the push inside settleApproved refuses a project that still carries the flag
      if (!verdict && submission.projectId) {
        await prisma.project.update({
          where: { id: submission.projectId },
          data: { doubleDipYsws: null, doubleDipMatchedOn: null, doubleDipCheckedAt: new Date() },
        });
      }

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
          newHours,
          since,
          via: "mcp",
        },
        description: `Reinstated double-dip rejection for submission "${submission.title}"`,
      });

      return toolResult({
        submissionId,
        newHours,
        since,
        credits: settled.credits,
        unified: settled.unified,
      });
    },
  );
}
