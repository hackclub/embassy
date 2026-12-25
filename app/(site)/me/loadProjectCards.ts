import { prisma } from "@/lib/prisma";
import type { ProjectCardData } from "./ProjectCard";
import {
  attachGithubMeta,
  attachHackatimeHours,
  attachSlackNames,
  toProjectCardData,
} from "./projectData";

export async function loadProjectCards(
  userId: string,
  projectId?: string,
): Promise<ProjectCardData[]> {
  const projects = await prisma.project.findMany({
    where: {
      ...(projectId ? { id: projectId } : {}),
      deletedAt: null,
      OR: [{ userId }, { members: { some: { userId } } }],
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      description: true,
      githubUrl: true,
      demoUrl: true,
      journalUrl: true,
      hackatimeProjects: true,
      unclaimedSeconds: true,
      aiDeclaration: true,
      thumbnailUrl: true,
      zineUrl: true,
      track: true,
      members: {
        select: {
          id: true,
          userId: true,
          role: true,
          user: { select: { slackId: true } },
        },
      },
      hackatimeClaims: {
        select: { userId: true, name: true },
      },
      submissions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          status: true,
          reviewReason: true,
          hackatimeHours: true,
          ariSendError: true,
          creditsAwarded: true,
          zineBonus: true,
          ariDecision: true,
          ariPhase: true,
          unifiedError: true,
        },
      },
    },
  });

  const cardData = projects.map((project) =>
    toProjectCardData(project, userId),
  );
  const [withGithub, withTrackedHours] = await Promise.all([
    attachGithubMeta(cardData),
    attachHackatimeHours(cardData, userId),
  ]);
  const withSlackNames = await attachSlackNames(withTrackedHours);
  return withSlackNames.map((card, index) => {
    const github = withGithub[index]?.github;
    return github ? { ...card, github } : card;
  });
}
