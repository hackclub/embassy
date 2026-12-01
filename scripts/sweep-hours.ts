import { prisma } from "../lib/prisma";
import { sweepUnclaimedSeconds } from "../lib/journal-time";

const apply = process.argv.includes("--apply");

const projects = await prisma.project.findMany({
  where: { hackatimeProjects: { isEmpty: false } },
  select: {
    id: true,
    userId: true,
    title: true,
    unclaimedSeconds: true,
    user: { select: { email: true } },
  },
});

let swept = 0;
let failed = 0;
for (const p of projects) {
  const backlog = await sweepUnclaimedSeconds(p.userId, p.id).catch(() => {
    failed += 1;
    return 0;
  });
  if (backlog > 0) {
    swept += 1;
    console.log(
      `  ${(backlog / 3600).toFixed(2)}h  ${p.title.padEnd(24)} ${p.user.email}` +
        (apply ? "" : "  (dry run)"),
    );
  }
}

console.log(
  `\n${projects.length} linked projects, ${swept} with a backlog` +
    (failed ? `, ${failed} unreadable (link dead or Hackatime down)` : "") +
    (apply ? ", swept." : ". Re-run with --apply to write."),
);

await prisma.$disconnect();