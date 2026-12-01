import { prisma } from "@/lib/prisma";

export async function addWaitlistEmail(
  email: string,
): Promise<"added" | "exists"> {
  const normalized = email.trim().toLowerCase();
  const { count } = await prisma.waitlistSignup.createMany({
    data: [{ email: normalized }],
    skipDuplicates: true,
  });
  return count > 0 ? "added" : "exists";
}
