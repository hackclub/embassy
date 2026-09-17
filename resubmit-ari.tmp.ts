import { PrismaClient } from "/home/cloudglides/embassy/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { Ari } from "@hackclub/ari";
import { fetchTrackedTime, getLinkedAccount } from "/home/cloudglides/embassy/lib/hackatime";
import { YSWS_START_DATE } from "/home/cloudglides/embassy/lib/constants";
import {
  assertSubmissionCanBeCreated,
  lockSubmissionUser,
} from "/home/cloudglides/embassy/lib/submission-accounting";
import { sendSubmissionToAri } from "/home/cloudglides/embassy/lib/ari";

const OLD_SUBMISSION_ID = "cmu60o8vv0069wmgq81ybzzvc";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
const client = new Ari({ programId: process.env.ARI_PROGRAM_ID!, signingSecret: process.env.ARI_SIGNING_SECRET! });

// --- Step 1: withdraw the stuck ship on Ari's side ---
try {
  const w = await client.ships.withdraw(OLD_SUBMISSION_ID);
  console.log("withdraw:", JSON.stringify(w));
} catch (e) {
  console.log("withdraw error:", e instanceof Error ? e.message.slice(0, 300) : e);
}
try {
  const st = await client.ships.status({ external_id: OLD_SUBMISSION_ID });
  console.log("post-withdraw status:", JSON.stringify(st));
} catch (e) {
  console.log("post-withdraw status error:", e instanceof Error ? e.message.slice(0, 300) : e);
}

// --- Step 2: load owner + project ---
const old = await prisma.submission.findUnique({ where: { id: OLD_SUBMISSION_ID } });
if (!old) throw new Error("old submission row missing");
const userId = old.userId;
const projectId = old.projectId!;
console.log("owner:", userId, "project:", projectId);

// --- Step 3: delete stuck local submission (frees project+source for resubmit) ---
await prisma.submission.delete({ where: { id: OLD_SUBMISSION_ID } });
console.log("deleted stuck local submission");

// --- Step 4: fix project URLs (publicly reachable only; null thumbnail -> dev placeholder) ---
await prisma.project.update({
  where: { id: projectId },
  data: {
    githubUrl: "https://github.com/hackclub/embassy",
    demoUrl: "https://github.com/hackclub/embassy",
    thumbnailUrl: null,
  },
});
console.log("project URLs fixed");

// --- Step 5: recreate submission exactly like submitProjectAction ---
const linked = await getLinkedAccount(userId);
if (!linked) throw new Error("Hackatime not linked");
const project = await prisma.project.findFirst({
  where: { id: projectId, userId },
  select: { id: true, title: true, description: true, hackatimeProject: true },
});
if (!project?.description || !project.hackatimeProject) throw new Error("project incomplete");
const tracked = await fetchTrackedTime(linked.accessToken, [project.hackatimeProject], YSWS_START_DATE);
const seconds = tracked?.get(project.hackatimeProject);
if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
  throw new Error("Couldn't verify Hackatime hours");
}
const source = {
  hackatimeSourceUid: linked.hackatimeUid,
  hackatimeSourceProject: project.hackatimeProject,
  hackatimeSourceStartDate: YSWS_START_DATE,
};
const submission = await prisma.$transaction(async (tx) => {
  await lockSubmissionUser(tx, userId);
  await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${project.id} FOR UPDATE`;
  await assertSubmissionCanBeCreated(tx, userId, project.id, source);
  const membership = await tx.orgMember.findFirst({ where: { userId }, orderBy: { id: "asc" } });
  const full = await tx.project.findFirst({ where: { id: project.id, userId } });
  return tx.submission.create({ data: {
    userId,
    orgId: membership?.orgId ?? null,
    projectId: project.id,
    title: project.title,
    description: project.description,
    url: full!.githubUrl ?? full!.demoUrl,
    hackatimeHours: Math.round((seconds / 3600) * 100) / 100,
    ...source,
  } });
}, { isolationLevel: "ReadCommitted" });
console.log("new submission:", submission.id, "hours:", submission.hackatimeHours);

// --- Step 6: send to Ari ---
const sent = await sendSubmissionToAri(submission.id);
console.log("ari send:", JSON.stringify(sent));
const st2 = await client.ships.status({ external_id: submission.id }).catch((e) => ({ error: String(e).slice(0, 200) }));
console.log("new ship status:", JSON.stringify(st2));

await prisma.$disconnect();
await pool.end();
