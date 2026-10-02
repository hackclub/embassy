import { prisma } from "@/lib/prisma";

/**
 * Insert-or-ignore on the unique email, matching the previous
 * `INSERT ... ON CONFLICT ("email") DO NOTHING` semantics: a repeat signup is
 * not an error and must not create a second row.
 *
 * This deliberately goes through the shared Prisma client rather than opening a
 * second `pg.Pool`. The old version held its own pool of up to 5 connections,
 * outside the lifecycle of `lib/prisma.ts`, purely to run this one statement.
 */
export async function addWaitlistEmail(
  email: string,
): Promise<"added" | "exists"> {
  const normalized = email.trim().toLowerCase();
  // `createMany` with skipDuplicates reports how many rows were actually
  // inserted, which is what distinguishes "added" from "exists".
  const { count } = await prisma.waitlistSignup.createMany({
    data: [{ email: normalized }],
    skipDuplicates: true,
  });
  return count > 0 ? "added" : "exists";
}
