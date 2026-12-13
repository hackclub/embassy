import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { invalid } from "../../errors";
import { buildPage, pageWindow, type PageWindow } from "../../pagination";
import { serializeUserSummaries, userSummarySelect } from "./serialize";

export interface UserListQuery {
  q: string | undefined;
  status: "active" | "banned" | undefined;
  sort: "joined" | "balance" | "approved_hours" | undefined;
  limit: number | undefined;
  cursor: string | undefined;
}

export const maxApprovedHoursSortRows = 20_000;

export function userWhere(
  query: UserListQuery,
  pii: boolean,
): Prisma.UserWhereInput {
  const search = query.q?.trim();
  const contains = (field: string) => ({
    [field]: { contains: search, mode: "insensitive" as const },
  });
  return {
    ...(query.status === "banned" ? { bannedAt: { not: null } } : {}),
    ...(query.status === "active" ? { bannedAt: null } : {}),
    ...(search
      ? {
          OR: [
            { id: search },
            contains("slackId"),
            ...(pii
              ? [contains("name"), contains("displayName"), contains("email")]
              : []),
          ],
        }
      : {}),
  };
}

async function idsByApprovedHours(
  where: Prisma.UserWhereInput,
  window: PageWindow,
): Promise<string[]> {
  const matching = await prisma.user.findMany({
    where,
    select: { id: true },
    take: maxApprovedHoursSortRows,
  });
  const ids = matching.map((row) => row.id);
  if (ids.length === 0) return [];
  const ordered = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT u."id"
    FROM "User" u
    LEFT JOIN (
      SELECT "userId", SUM("ariApprovedHours") AS hours
      FROM "Submission"
      WHERE "status" = 'ACCEPTED'::"SubmissionStatus"
      GROUP BY "userId"
    ) s ON s."userId" = u."id"
    WHERE u."id" = ANY(${ids})
    ORDER BY COALESCE(s.hours, 0) DESC, u."id" ASC
    OFFSET ${window.offset} LIMIT ${window.limit + 1}`);
  return ordered.map((row) => row.id);
}

export async function listUsers(query: UserListQuery, pii: boolean) {
  const window = pageWindow(query);
  const where = userWhere(query, pii);
  const select = userSummarySelect(pii);
  const total = await prisma.user.count({ where });

  let rows;
  if (query.sort === "approved_hours") {
    if (total > maxApprovedHoursSortRows)
      throw invalid(
        "Too many users match to sort by approved_hours. Narrow the search with q or status.",
        "sort",
      );
    const ids = await idsByApprovedHours(where, window);
    const found = await prisma.user.findMany({
      where: { id: { in: ids } },
      select,
    });
    const byId = new Map(found.map((row) => [row.id, row]));
    rows = ids.flatMap((id) => byId.get(id) ?? []);
  } else {
    rows = await prisma.user.findMany({
      where,
      select,
      orderBy:
        query.sort === "balance"
          ? [{ creditsBalance: "desc" }, { id: "asc" }]
          : [{ createdAt: "desc" }, { id: "asc" }],
      skip: window.offset,
      take: window.limit + 1,
    });
  }
  const page = buildPage(rows, window, total);
  return { ...page, data: await serializeUserSummaries(page.data, pii) };
}
