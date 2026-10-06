#!/usr/bin/env bun

import { prisma } from "../lib/prisma";

// Local-only. Puts one project in each inbox state so the list can be looked at
// without waiting for real reviews. Refuses to touch anything but a local database,
// because running it against production would fabricate review decisions.

const host = process.env.DATABASE_URL ?? "";
if (!/(localhost|127\.0\.0\.1)/.test(host)) {
  console.error(
    "seed-inbox-dummy: DATABASE_URL does not point at localhost. Refusing, because " +
      "this writes fake review decisions.",
  );
  process.exit(1);
}

const REVIEWER_NOTE = [
  "The repository is private, so we could not read the code.",
  "",
  "Make it public and send it again.",
].join("\n");

const cases = [
  {
    title: "Nightbus",
    description: "A bus timetable that works when the signal does not.",
    status: "REJECTED" as const,
    reviewReason: REVIEWER_NOTE,
    ariDecision: "rejected",
    ariSubmissionId: "dummy-rejected",
    ariPhase: "reviewed",
    creditsAwarded: null,
    ariSendError: null,
    unifiedError: null,
  },
  {
    title: "Tidewatch",
    description: "Tracks river levels from a phone in a wet field.",
    status: "ACCEPTED" as const,
    reviewReason: "Works well, and the notes were useful. Ship it.",
    ariDecision: "approved",
    ariSubmissionId: "dummy-approved",
    ariPhase: "reviewed",
    creditsAwarded: 12,
    ariSendError: null,
    unifiedError: "Airtable returned 502 on the push.",
  },
  {
    title: "Pigeon Post",
    description: "Routes messages between two buildings with actual birds.",
    status: "SUBMITTED" as const,
    reviewReason: null,
    ariDecision: null,
    ariSubmissionId: null,
    ariPhase: null,
    creditsAwarded: null,
    ariSendError: "Ari returned an unreadable response with status 404.",
    unifiedError: null,
  },
  {
    title: "Quiet Hours",
    description: "A scheduler that knows when not to bother you.",
    status: "SUBMITTED" as const,
    reviewReason: null,
    ariDecision: "changes",
    ariSubmissionId: "dummy-changes",
    ariPhase: "reviewed",
    creditsAwarded: null,
    ariSendError: null,
    unifiedError: null,
  },
];

try {
  const user = await prisma.user.findFirst({
    where: { email: { not: null } },
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true },
  });
  if (!user) {
    console.error("seed-inbox-dummy: no user with an email. Sign in once first.");
    process.exit(1);
  }

  console.log(`seeding for ${user.email}`);

  for (const c of cases) {
    const existing = await prisma.project.findFirst({
      where: { userId: user.id, title: c.title },
      select: { id: true },
    });
    const project =
      existing ??
      (await prisma.project.create({
        data: {
          userId: user.id,
          title: c.title,
          description: c.description,
        },
        select: { id: true },
      }));

    await prisma.submission.deleteMany({ where: { projectId: project.id } });
    await prisma.submission.create({
      data: {
        userId: user.id,
        projectId: project.id,
        title: c.title,
        status: c.status,
        reviewReason: c.reviewReason,
        ariDecision: c.ariDecision,
        ariSubmissionId: c.ariSubmissionId,
        ariPhase: c.ariPhase,
        creditsAwarded: c.creditsAwarded,
        ariSendError: c.ariSendError,
        unifiedError: c.unifiedError,
      },
    });
    console.log(`  ${c.title} -> ${c.status}`);
  }

  console.log("done. Open /me and open the Inbox.");
} finally {
  await prisma.$disconnect();
}