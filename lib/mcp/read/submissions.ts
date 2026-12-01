import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { actorNameResolver, actorNameSelect } from "./actorNames";
import { prisma } from "@/lib/prisma";
import { SubmissionStatus } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { iso, page, pageArgs, toolResult, type McpActor } from "../shared";

const pageFields = {
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
};

export function registerSubmissionReadTools(server: McpServer, actor: McpActor): void {
  server.registerTool(
    "list_submissions",
    {
      description: "List submissions with review status, Ari phase, fraud verdict and credits.",
      inputSchema: z.object({
        userId: z.string().min(1).optional(),
        status: z.enum(SubmissionStatus).optional(),
        ariPhase: z.string().trim().min(1).optional(),
        ariFraudVerdict: z.string().trim().min(1).optional(),
        query: z.string().trim().min(1).optional(),
        ...pageFields,
      }),
    },
    async ({ userId, status, ariPhase, ariFraudVerdict, query, limit, offset }) => {
      const where: Prisma.SubmissionWhereInput = {};
      if (userId) where.userId = userId;
      if (status) where.status = status;
      if (ariPhase) where.ariPhase = ariPhase;
      if (ariFraudVerdict) where.ariFraudVerdict = ariFraudVerdict;
      if (query) where.title = { contains: query, mode: "insensitive" };

      const { take, skip } = pageArgs(limit, offset);
      const [rows, total] = await Promise.all([
        prisma.submission.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take,
          skip,
          select: {
            id: true,
            title: true,
            userId: true,
            user: { select: actorNameSelect(actor) },
            status: true,
            ariPhase: true,
            ariDecision: true,
            ariApprovedHours: true,
            creditsAwarded: true,
            hackatimeHours: true,
            ariFraudVerdict: true,
            createdAt: true,
            updatedAt: true,
            projectId: true,
          },
        }),
        prisma.submission.count({ where }),
      ]);

      const nameOf = await actorNameResolver(
        actor,
        rows.map((row) => row.user),
      );
      const items = rows.map((row) => ({
        id: row.id,
        title: row.title,
        userId: row.userId,
        displayName: nameOf(row.user),
        status: row.status,
        ariPhase: row.ariPhase,
        ariDecision: row.ariDecision,
        ariApprovedHours: row.ariApprovedHours,
        creditsAwarded: row.creditsAwarded,
        hackatimeHours: row.hackatimeHours,
        ariFraudVerdict: row.ariFraudVerdict,
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
        projectId: row.projectId,
      }));
      return toolResult(page(items, total, limit, offset));
    },
  );

  server.registerTool(
    "get_submission",
    {
      description: "Fetch one submission with review, Ari, unified handoff and Hackatime fields.",
      inputSchema: z.object({ id: z.string().min(1) }),
    },
    async ({ id }) => {
      const submission = await prisma.submission.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          user: { select: actorNameSelect(actor) },
          title: true,
          description: true,
          url: true,
          image: true,
          orgId: true,
          projectId: true,
          status: true,
          reviewReason: true,
          reviewedAt: true,
          reviewedById: true,
          aiUseDeclaration: true,
          aiUsed: true,
          noteForReviewer: true,
          ariSubmissionId: true,
          ariPhase: true,
          ariDecision: true,
          ariLastSyncAt: true,
          ariSendError: true,
          ariApprovedHours: true,
          ariTechnicalFeatures: true,
          ariHackatimeProjects: true,
          ariFraudVerdict: true,
          ariFraudTrustScore: true,
          ariFraudChecks: true,
          ariFraudCheckedAt: true,
          unifiedAirtableRecordId: true,
          unifiedError: true,
          unifiedSentAt: true,
          unifiedClaimedAt: true,
          hackatimeSourceUid: true,
          hackatimeSourceProjects: true,
          hackatimeSourceStartDate: true,
          hackatimeHours: true,
          journalEvidence: true,
          creditsAwarded: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      if (!submission) throw new Error("Submission not found.");

      const { user, ...submissionData } = submission;
      const nameOf = await actorNameResolver(actor, [user]);
      return toolResult({
        ...submissionData,
        displayName: nameOf(user),
        reviewedAt: iso(submission.reviewedAt),
        ariLastSyncAt: iso(submission.ariLastSyncAt),
        ariFraudCheckedAt: iso(submission.ariFraudCheckedAt),
        unifiedSentAt: iso(submission.unifiedSentAt),
        unifiedClaimedAt: iso(submission.unifiedClaimedAt),
        createdAt: iso(submission.createdAt),
        updatedAt: iso(submission.updatedAt),
      });
    },
  );
}
