import { prisma } from "../lib/prisma";

const email = process.argv.find((arg) => arg.startsWith("--email="))?.slice("--email=".length);
const apply = process.argv.includes("--apply");

if (!email) {
  console.error("Usage: bun scripts/reset-tour.ts --email=you@example.com [--apply]");
  process.exit(1);
}

const user = await prisma.user.findFirst({ where: { email }, select: { id: true } });
if (!user) {
  console.error("No user with that email.");
  process.exit(1);
}

const [journals, submissions, projects] = await Promise.all([
  prisma.journalEntry.count({ where: { userId: user.id } }),
  prisma.submission.count({ where: { userId: user.id } }),
  prisma.project.count({ where: { userId: user.id } }),
]);

if (!apply) {
  console.log(`Would delete ${projects} projects, ${journals} journal entries, ${submissions} submissions for ${email}. Re-run with --apply.`);
  await prisma.$disconnect();
  process.exit(0);
}

await prisma.journalEntry.deleteMany({ where: { userId: user.id } });
await prisma.submission.deleteMany({ where: { userId: user.id } });
await prisma.project.deleteMany({ where: { userId: user.id } });
console.log(`Deleted ${projects} projects, ${journals} journal entries, ${submissions} submissions for ${email}.`);
console.log("Then open http://localhost:3000/me/projects?tour=1 to replay the tour from zero.");
await prisma.$disconnect();
