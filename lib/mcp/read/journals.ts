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

export function registerJournalReadTools(server: McpServer, actor: McpActor): void {
  server.registerTool(
    "list_journals",
    {
      description: "List build-log entries with an excerpt, delivery metadata and owner.",
      inputSchema: z.object({
        userId: z.string().min(1).optional(),
        projectId: z.string().min(1).optional(),
        query: z.string().trim().min(1).optional(),
        ...pageFields,
      }),
    },
    async ({ userId, projectId, query, limit, offset }) => {
      const where: Prisma.JournalEntryWhereInput = {};
      if (userId) where.userId = userId;
      if (projectId) where.projectId = projectId;
      if (query) where.title = { contains: query, mode: "insensitive" };

      const { take, skip } = pageArgs(limit, offset);
      const [rows, total] = await Promise.all([
        prisma.journalEntry.findMany({
          where,
          orderBy: { entryDate: "desc" },
          take,
          skip,
          select: {
            id: true,
            userId: true,
            user: { select: actorNameSelect(actor) },
            projectId: true,
            project: { select: { title: true } },
            title: true,
            content: true,
            entryDate: true,
            imageUrls: true,
            capturedSeconds: true,
          },
        }),
        prisma.journalEntry.count({ where }),
      ]);

      const nameOf = await actorNameResolver(
        actor,
        rows.map((row) => row.user),
      );
      const items = rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        displayName: nameOf(row.user),
        projectId: row.projectId,
        projectTitle: row.project?.title ?? null,
        title: row.title,
        entryDate: iso(row.entryDate),
        excerpt: excerpt(row.content),
        imageCount: row.imageUrls.length,
        capturedSeconds: row.capturedSeconds,
      }));
      return toolResult(page(items, total, limit, offset));
    },
  );

  server.registerTool(
    "get_journal",
    {
      description: "Fetch one build-log entry with its full content and image URLs.",
      inputSchema: z.object({ id: z.string().min(1) }),
    },
    async ({ id }) => {
      const entry = await prisma.journalEntry.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          user: { select: actorNameSelect(actor) },
          projectId: true,
          project: { select: { title: true } },
          title: true,
          content: true,
          entryDate: true,
          imageUrls: true,
          capturedSeconds: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      if (!entry) throw new Error("Journal entry not found.");
      const nameOf = await actorNameResolver(actor, [entry.user]);

      return toolResult({
        id: entry.id,
        userId: entry.userId,
        displayName: nameOf(entry.user),
        projectId: entry.projectId,
        projectTitle: entry.project?.title ?? null,
        title: entry.title,
        content: entry.content,
        entryDate: iso(entry.entryDate),
        imageUrls: entry.imageUrls,
        imageCount: entry.imageUrls.length,
        capturedSeconds: entry.capturedSeconds,
        createdAt: iso(entry.createdAt),
        updatedAt: iso(entry.updatedAt),
      });
    },
  );
}
