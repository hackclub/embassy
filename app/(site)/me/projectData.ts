import type { ProjectCardData, SubmissionStatus } from "./ProjectCard";
import { getRepoMeta } from "@/lib/github";
import { getLinkedAccount } from "@/lib/hackatime";
import { getProjectStatsMap } from "@/lib/hackatime";
import { asLapseEvidence } from "@/lib/journal-lapse";

export type ProjectRow = {
  id: string;
  title: string;
  description: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  hackatimeProjects: string[];
  aiDeclaration: string | null;
  thumbnailUrl: string | null;
  journalEntries: {
    id: string;
    title: string;
    content: string;
    entryDate: Date;
    lapseIds: string[];
    lapseEvidence: unknown;
  }[];
  submissions: {
    status: SubmissionStatus;
    reviewReason: string | null;
    hackatimeHours: number | null;
    ariSendError: string | null;
    creditsAwarded: number | null;
    ariDecision: string | null;
    unifiedError: string | null;
  }[];
};

export function toProjectCardData(p: ProjectRow): ProjectCardData {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    githubUrl: p.githubUrl,
    demoUrl: p.demoUrl,
    hackatimeProjects: p.hackatimeProjects,
    aiDeclaration: p.aiDeclaration,
    thumbnailUrl: p.thumbnailUrl,
    submissionStatus: p.submissions[0]?.status ?? null,
    reviewReason: p.submissions[0]?.reviewReason ?? null,
    hackatimeHours: p.submissions[0]?.hackatimeHours ?? null,
    ariSendError: p.submissions[0]?.ariSendError ?? null,
    creditsAwarded: p.submissions[0]?.creditsAwarded ?? null,
    ariDecision: p.submissions[0]?.ariDecision ?? null,
    unifiedError: p.submissions[0]?.unifiedError ?? null,
    // Any accepted submission closes the build log. Approval is the end of the
    // project, and the credit ledger is final at that point, so a later entry
    // would rewrite the hour count the maker was paid on.
    journalClosed: p.submissions.some((s) => s.status === "ACCEPTED"),
    journalEntries: p.journalEntries.map((e) => ({
      id: e.id,
      title: e.title,
      content: e.content,
      entryDate: e.entryDate.toISOString(),
      lapseIds: e.lapseIds,
      lapseEvidence: asLapseEvidence(e.lapseEvidence),
    })),
  };
}

export async function attachGithubMeta(
  cards: ProjectCardData[],
): Promise<ProjectCardData[]> {
  return Promise.all(
    cards.map(async (c) => {
      const meta = await getRepoMeta(c.githubUrl);
      return meta ? { ...c, github: meta } : c;
    }),
  );
}

export async function attachHackatimeStats(
  cards: ProjectCardData[],
  userId: string,
): Promise<ProjectCardData[]> {
  const linked = await getLinkedAccount(userId);
  if (!linked) return cards;

  const projectNames = [
    ...new Set(cards.flatMap((c) => c.hackatimeProjects).filter(Boolean)),
  ];
  if (projectNames.length === 0) return cards;

  const statsMap = await getProjectStatsMap(
    linked.hackatimeUid,
    linked.accessToken,
    projectNames,
  );
  if (!statsMap) return cards;

  return cards.map((c) => {
    if (c.hackatimeProjects.length === 0) return c;
    const total = c.hackatimeProjects.reduce(
      (sum, name) => sum + (statsMap.get(name)?.totalSeconds ?? 0),
      0,
    );
    if (total <= 0) return c;
    const topLanguage =
      c.hackatimeProjects.map((n) => statsMap.get(n)?.topLanguage).find(Boolean) ?? "";
    return {
      ...c,
      topLanguage: topLanguage || null,
      hackatimeHours: Math.round((total / 3600) * 100) / 100,
    };
  });
}
