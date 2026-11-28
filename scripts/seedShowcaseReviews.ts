import { prisma } from "../lib/prisma";

const reviewPlan = [
  {
    title: "Pocket weather station",
    status: "ACCEPTED" as const,
    decision: "approved",
    hours: 12.5,
    credits: 138,
    hoursAgo: 3,
    note: "really clean build, the enclosure photos sold it. loved the battery graph in your readme. approved at full hours, enjoy the stamps!",
  },
  {
    title: "Chess clock in the terminal",
    status: "REJECTED" as const,
    decision: "changes",
    hours: 6,
    credits: null,
    hoursAgo: 20,
    note: "almost there! the demo link 404s and the readme doesn't say how to run it. fix those two and send it back, happy to look again.",
  },
  {
    title: "Recipe scaler",
    status: "ACCEPTED" as const,
    decision: "approved",
    hours: 4,
    credits: 40,
    hoursAgo: 50,
    note: "nice small tool. we counted 4h instead of 5.5h since some of the journal was planning without commits.\n\nHours: 4 counted (5.5 tracked).",
  },
  {
    title: "Discord bot clone",
    status: "REJECTED" as const,
    decision: "rejected",
    hours: 3,
    credits: null,
    hoursAgo: 96,
    note: "this one is mostly a tutorial copy, so we can't accept it. make it your own (new commands, your own idea) and ship it as a new project.",
  },
];

export async function seedReviews(
  idPrefix: string,
  now: Date,
): Promise<number> {
  // real local accounts get reviewed ships so the notification card has messages
  const realUsers = await prisma.user.findMany({
    where: { id: { not: { startsWith: idPrefix } } },
    select: { id: true },
    take: 10,
  });
  let created = 0;
  for (const [userIndex, user] of realUsers.entries()) {
    for (const [planIndex, plan] of reviewPlan.entries()) {
      const key = `${idPrefix}review-${userIndex + 1}-${planIndex + 1}`;
      const reviewedAt = new Date(now.getTime() - plan.hoursAgo * 3600 * 1000);
      const projectData = {
        userId: user.id,
        title: plan.title,
        description: `${plan.title}, a dummy project for the review notifications.`,
      };
      await prisma.project.upsert({
        where: { id: key },
        update: projectData,
        create: { id: key, ...projectData },
      });
      const submissionData = {
        userId: user.id,
        projectId: key,
        title: plan.title,
        description: projectData.description,
        status: plan.status,
        journalHours: plan.hours,
        ariApprovedHours: plan.status === "ACCEPTED" ? plan.hours : null,
        creditsAwarded: plan.credits,
        ariDecision: plan.decision,
        ariPhase: "reviewed",
        reviewReason: plan.note,
        reviewedAt,
        createdAt: new Date(reviewedAt.getTime() - 2 * 24 * 3600 * 1000),
      };
      await prisma.submission.upsert({
        where: { id: key },
        update: submissionData,
        create: { id: key, ...submissionData },
      });
      created++;
    }
  }
  return created;
}

export async function clearReviews(idPrefix: string): Promise<void> {
  const prefix = `${idPrefix}review-`;
  const submissions = await prisma.submission.deleteMany({
    where: { id: { startsWith: prefix } },
  });
  const projects = await prisma.project.deleteMany({
    where: { id: { startsWith: prefix } },
  });
  console.log(
    `cleared ${submissions.count} review submissions and ${projects.count} review projects`,
  );
}
