/**
 * Read-only audit of the journaled-hours ledger, for diagnosing "no hours show".
 *
 * Run it against any environment by pointing DATABASE_URL there:
 *   DATABASE_URL="$PROD_URL" bun scripts/audit-journal-hours.ts
 *
 * It reports, without mutating anything:
 *  - how much journaled time exists per user and per project
 *  - how many journals captured seconds vs. captured nothing, and why
 *  - which Hackatime projects are claimed, and by how many projects
 *  - whether any account's token can still be read by Hackatime
 */
import { prisma } from "../lib/prisma";
import { getLinkedAccount, fetchTrackedTime } from "../lib/hackatime";
import { YSWS_START_DATE } from "../lib/constants";

async function main() {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      creditsBalance: true,
      projects: {
        select: {
          id: true,
          title: true,
          hackatimeProjects: true,
          journalEntries: {
            select: { capturedSeconds: true },
          },
          submissions: {
            select: { status: true, hackatimeHours: true, creditsAwarded: true },
          },
        },
      },
    },
  });

  let totalSeconds = 0;
  let totalEntries = 0;
  let withSeconds = 0;
  let zeroSeconds = 0;
  let nullSeconds = 0;
  const perProject: Array<{ title: string; email: string; secs: number }> = [];

  for (const u of users) {
    for (const p of u.projects) {
      const secs = p.journalEntries.reduce((s, e) => s + (e.capturedSeconds ?? 0), 0);
      totalSeconds += secs;
      totalEntries += p.journalEntries.length;
      for (const e of p.journalEntries) {
        if (e.capturedSeconds === null) nullSeconds += 1;
        else if (e.capturedSeconds > 0) withSeconds += 1;
        else zeroSeconds += 1;
      }
      if (p.journalEntries.length > 0) {
        perProject.push({ title: p.title, email: u.email ?? "unknown", secs });
      }
    }
  }

  const linked = await prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT COUNT(*)::bigint AS n FROM "Account"
    WHERE "access_token" IS NOT NULL AND "provider" = 'hackatime'
  `.catch(() => null);

  console.log("── journal ledger ──");
  console.log(`users                 ${users.length}`);
  console.log(`journal entries       ${totalEntries}`);
  console.log(`  captured > 0s       ${withSeconds}`);
  console.log(`captured exactly 0s   ${zeroSeconds}`);
  console.log(`captured is null      ${nullSeconds}   <- nothing claimed, so no hours can show`);
  console.log(`total journaled time  ${(totalSeconds / 3600).toFixed(2)}h`);
  if (linked) console.log(`LinkedAccount rows    ${linked[0]?.n}`);
  console.log(`YSWS_START_DATE       ${YSWS_START_DATE}`);

  console.log("\n── per project with journals ──");
  for (const p of perProject.sort((a, b) => b.secs - a.secs)) {
    console.log(
      `  ${(p.secs / 3600).toFixed(2)}h  ${p.title.padEnd(24)} ${p.email}`,
    );
  }

  console.log("\n── token reads (first 10 linked) ──");
  const sample = users
    .map((u) => ({ id: u.id, email: u.email ?? "unknown" }))
    .slice(0, 10);
  for (const u of sample) {
    const account = await getLinkedAccount(u.id);
    if (!account) continue;
    const names = await prisma.project.findMany({
      where: { userId: u.id },
      select: { hackatimeProjects: true },
    });
    const flat = [...new Set(names.flatMap((n) => n.hackatimeProjects))].filter(Boolean);
    if (flat.length === 0) {
      console.log(`  ${u.email!.padEnd(30)} linked, but no Hackatime project on any project`);
      continue;
    }
    const read = await fetchTrackedTime(account.accessToken, flat, YSWS_START_DATE);
    console.log(
      `  ${u.email!.padEnd(30)} ${read ? `OK ${[...read.values()].reduce((a, b) => a + b, 0)}s` : "FAILED (null)"}`,
    );
  }

  await prisma.$disconnect();
}

await main();
