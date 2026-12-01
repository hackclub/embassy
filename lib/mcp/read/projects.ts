import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { actorNameResolver, actorNameSelect } from "./actorNames";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { excerpt, iso, page, pageArgs, toolResult, type McpActor } from "../shared";

const pageFields = {
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
};

export function registerProjectReadTools(server: McpServer, actor: McpActor): void {
  server.registerTool(
    "list_projects",
    {
      description: "List projects with track, flag state and journal/submission counts.",
      inputSchema: z.object({
        userId: z.string().min(1).optional(),
        flagged: z.boolean().optional(),
        query: z.string().trim().min(1).optional(),
        ...pageFields,
      }),
    },
    async ({ userId, flagged, query, limit, offset }) => {
      const where: Prisma.ProjectWhereInput = {};
      if (userId) where.userId = userId;
      if (flagged !== undefined) where.flaggedAt = flagged ? { not: null } : null;
      if (query) where.title = { contains: query, mode: "insensitive" };

      const { take, skip } = pageArgs(limit, offset);
      const [rows, total] = await Promise.all([
        prisma.project.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take,
          skip,
          select: {
            id: true,
            title: true,
            userId: true,
            user: { select: actorNameSelect(actor) },
            track: true,
            flaggedAt: true,
            flaggedReason: true,
            unclaimedSeconds: true,
            createdAt: true,
            updatedAt: true,
            _count: { select: { journalEntries: true, submissions: true } },
          },
        }),
        prisma.project.count({ where }),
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
        track: row.track,
        flaggedAt: iso(row.flaggedAt),
        flaggedReason: row.flaggedReason,
        unclaimedSeconds: row.unclaimedSeconds,
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
        _count: row._count,
      }));
      return toolResult(page(items, total, limit, offset));
    },
  );

  server.registerTool(
    "get_project",
    {
      description: "Fetch one project with members, submissions and journal summaries.",
      inputSchema: z.object({ id: z.string().min(1) }),
    },
    async ({ id }) => {
      const project = await prisma.project.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          title: true,
          description: true,
          githubUrl: true,
          demoUrl: true,
          hackatimeProjects: true,
          unclaimedSeconds: true,
          track: true,
          aiDeclaration: true,
          thumbnailUrl: true,
          journalSourceUid: true,
          journalSourceProject: true,
          journalSourceStartDate: true,
          flaggedAt: true,
          flaggedReason: true,
          flaggedById: true,
          doubleDipYsws: true,
          doubleDipMatchedOn: true,
          doubleDipCheckedAt: true,
          createdAt: true,
          updatedAt: true,
          members: {
            orderBy: { joinedAt: "asc" },
            select: {
              userId: true,
              role: true,
              joinedAt: true,
              user: { select: actorNameSelect(actor) },
            },
          },
          submissions: {
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              title: true,
              status: true,
              ariPhase: true,
              ariDecision: true,
              ariApprovedHours: true,
              creditsAwarded: true,
              createdAt: true,
            },
          },
          journalEntries: {
            orderBy: { entryDate: "desc" },
            take: 50,
            select: { id: true, title: true, content: true, entryDate: true },
          },
        },
      });
      if (!project) throw new Error("Project not found.");

      const nameOf = await actorNameResolver(
        actor,
        project.members.map((member) => member.user),
      );
      return toolResult({
        ...project,
        flaggedAt: iso(project.flaggedAt),
        doubleDipCheckedAt: iso(project.doubleDipCheckedAt),
        createdAt: iso(project.createdAt),
        updatedAt: iso(project.updatedAt),
        members: project.members.map((member) => ({
          userId: member.userId,
          displayName: nameOf(member.user),
          role: member.role,
          joinedAt: iso(member.joinedAt),
        })),
        submissions: project.submissions.map((submission) => ({
          ...submission,
          createdAt: iso(submission.createdAt),
        })),
        journalEntries: project.journalEntries.map((entry) => ({
          id: entry.id,
          title: entry.title,
          entryDate: iso(entry.entryDate),
          excerpt: excerpt(entry.content),
        })),
      });
    },
  );
}
