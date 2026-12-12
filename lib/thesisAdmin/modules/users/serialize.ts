import { prisma } from "@/lib/prisma";
import { stampAmount } from "../../currency";
import {
  personSelect,
  serializePeople,
  serializePerson,
  type PersonRow,
} from "../../person";

export interface UserSummaryRow extends PersonRow {
  createdAt: Date;
  bannedAt: Date | null;
  role: string;
  creditsBalance: number;
  _count: { projects: number };
}

export const userSummarySelect = (pii: boolean) =>
  ({
    ...personSelect(pii),
    createdAt: true,
    bannedAt: true,
    role: true,
    creditsBalance: true,
    _count: { select: { projects: true } },
  }) as const;

export const rolesOf = (role: string) => [role.toLowerCase()];

export async function approvedHoursByUser(
  userIds: readonly string[],
): Promise<Map<string, number>> {
  if (userIds.length === 0) return new Map();
  const sums = await prisma.submission.groupBy({
    by: ["userId"],
    where: { userId: { in: [...userIds] }, status: "ACCEPTED" },
    _sum: { ariApprovedHours: true },
  });
  return new Map(
    sums.map((row) => [row.userId, row._sum.ariApprovedHours ?? 0]),
  );
}

export async function serializeUserSummaries(
  rows: readonly UserSummaryRow[],
  pii: boolean,
) {
  const [people, hours] = await Promise.all([
    serializePeople(rows, { pii }),
    approvedHoursByUser(rows.map((row) => row.id)),
  ]);
  return rows.map((row, index) => ({
    ...people[index],
    joined_at: row.createdAt.toISOString(),
    banned: row.bannedAt !== null,
    open_flags: 0,
    projects: row._count.projects,
    approved_hours: Math.round((hours.get(row.id) ?? 0) * 100) / 100,
    balance: stampAmount(row.creditsBalance),
    roles: rolesOf(row.role),
  }));
}

export async function serializeUserHeader(row: UserSummaryRow, pii: boolean) {
  const person = await serializePerson(row, { pii });
  return {
    ...person,
    joined_at: row.createdAt.toISOString(),
    banned: row.bannedAt !== null,
    roles: rolesOf(row.role),
  };
}
