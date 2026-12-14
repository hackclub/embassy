import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { defineModule, defineRoute } from "../../module";
import { notFound } from "../../errors";
import { buildPage, pageFields, pageWindow } from "../../pagination";
import { ok } from "../../types";
import { fields, optional } from "../../validation";
import {
  flagHandler,
  liftRejectionHandler,
  rejectPermanentlyHandler,
  resendHandler,
  revertHandler,
  statusHandler,
  unflagHandler,
  unifiedPushHandler,
} from "./handlers";
import {
  projectDetail,
  projectSelect,
  serializeProjects,
  serializeSubmission,
  submissionSelect,
} from "./serialize";

const statusValues = [
  "draft",
  "submitted",
  "fraud_review",
  "rejected",
  "accepted",
] as const;

const reason = () => fields.string({ min: 3, max: 500 });

function projectWhere(
  status: (typeof statusValues)[number] | undefined,
  search: string | undefined,
  pii: boolean,
): Prisma.ProjectWhereInput {
  const term = search?.trim();
  const contains = (field: string) => ({
    [field]: { contains: term, mode: "insensitive" as const },
  });
  return {
    deletedAt: null,
    ...(status === "draft"
      ? { submissions: { none: {} } }
      : status
        ? {
            submissions: {
              some: { status: status.toUpperCase() as "SUBMITTED" },
            },
          }
        : {}),
    ...(term
      ? {
          OR: [
            { id: term },
            contains("title"),
            { user: { slackId: term } },
            ...(pii ? [{ user: contains("email") }] : []),
          ],
        }
      : {}),
  };
}

export const projectsModule = defineModule({
  key: "projects",
  actions: [
    "list",
    "get",
    "flag",
    "unflag",
    "permanent_rejection",
    "submissions",
    "resend",
    "unified_push",
    "revert",
    "status",
  ],
  statuses: [...statusValues],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/projects",
      action: "list",
      query: {
        ...pageFields,
        q: optional(fields.string({ max: 100 })),
        status: optional(fields.oneOf(statusValues)),
      },
      handler: async ({ claims, query }) => {
        const window = pageWindow(query);
        const where = projectWhere(query.status, query.q, claims.pii);
        const total = await prisma.project.count({ where });
        const rows = await prisma.project.findMany({
          where,
          select: projectSelect,
          orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
          skip: window.offset,
          take: window.limit + 1,
        });
        const page = buildPage(rows, window, total);
        return ok({
          ...page,
          data: await serializeProjects(page.data, claims.pii),
        });
      },
    }),
    defineRoute({
      method: "GET",
      pattern: "/projects/:id",
      action: "get",
      handler: async ({ claims, params }) =>
        ok(await projectDetail(params.id as string, claims.pii)),
    }),
    defineRoute({
      method: "POST",
      pattern: "/projects/:id/flag",
      action: "flag",
      body: { reason: reason() },
      handler: flagHandler,
    }),
    defineRoute({
      method: "POST",
      pattern: "/projects/:id/unflag",
      action: "unflag",
      handler: unflagHandler,
    }),
    defineRoute({
      method: "POST",
      pattern: "/projects/:id/permanent_rejection",
      action: "permanent_rejection",
      body: { reason: reason() },
      handler: rejectPermanentlyHandler,
    }),
    defineRoute({
      method: "DELETE",
      pattern: "/projects/:id/permanent_rejection",
      action: "permanent_rejection",
      handler: liftRejectionHandler,
    }),
    defineRoute({
      method: "GET",
      pattern: "/projects/:id/submissions",
      action: "submissions",
      handler: async ({ params }) => {
        const exists = await prisma.project.findUnique({
          where: { id: params.id as string },
          select: { id: true },
        });
        if (!exists) throw notFound("No such project.");
        const rows = await prisma.submission.findMany({
          where: { projectId: params.id as string },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          select: submissionSelect,
        });
        return ok({ data: rows.map(serializeSubmission) });
      },
    }),
    defineRoute({
      method: "POST",
      pattern: "/submissions/:id/resend",
      action: "resend",
      handler: resendHandler,
    }),
    defineRoute({
      method: "POST",
      pattern: "/submissions/:id/unified_push",
      action: "unified_push",
      handler: unifiedPushHandler,
    }),
    defineRoute({
      method: "POST",
      pattern: "/submissions/:id/revert",
      action: "revert",
      mutatesMoney: true,
      body: {
        reason: fields.string({ min: 10, max: 500 }),
        reverseCredits: fields.boolean(),
        removeUnified: fields.boolean(),
      },
      handler: revertHandler,
    }),
    defineRoute({
      method: "POST",
      pattern: "/submissions/:id/status",
      action: "status",
      mutatesMoney: true,
      body: {
        status: fields.oneOf(["draft", "submitted", "rejected"] as const),
        reason: fields.string({ min: 10, max: 500 }),
      },
      handler: statusHandler,
    }),
  ],
});
