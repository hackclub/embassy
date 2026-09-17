import type { ProjectCardData, SubmissionStatus } from "./ProjectCard";
import { getRepoMeta } from "@/lib/github";
import { getLinkedAccount } from "@/lib/hackatime";
import { getProjectStatsMap } from "@/lib/hackatime";
import { asLapseEvidence } from "@/lib/journal-lapse";

/**
 * The Prisma project row shape returned by the /me pages' shared query
 * (project + journal entries + latest submission), mapped to the client
 * card's data type. Single source of truth for home + projects pages.
 */
export type ProjectRow = {
  id: string;
  title: string;
  description: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  hackatimeProject: string | null;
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
    ariPhase: string | null;
    ariSendError: string | null;
  }[];
};

export function toProjectCardData(p: ProjectRow): ProjectCardData {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    githubUrl: p.githubUrl,
    demoUrl: p.demoUrl,
    hackatimeProject: p.hackatimeProject,
    aiDeclaration: p.aiDeclaration,
    thumbnailUrl: p.thumbnailUrl,
    submissionStatus: p.submissions[0]?.status ?? null,
    reviewReason: p.submissions[0]?.reviewReason ?? null,
    hackatimeHours: p.submissions[0]?.hackatimeHours ?? null,
    ariPhase: p.submissions[0]?.ariPhase ?? null,
    ariSendError: p.submissions[0]?.ariSendError ?? null,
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

/**
 * Enrich cards with GitHub repo metadata (cached server-side, see
 * lib/github.ts). Never rejects — a repo without a usable URL, or a GitHub
 * failure, just leaves the card without `github`.
 */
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

  const projectNames = cards
    .filter((c) => c.hackatimeProject)
    .map((c) => c.hackatimeProject as string);
  if (projectNames.length === 0) return cards;

  const statsMap = await getProjectStatsMap(
    linked.hackatimeUid,
    linked.accessToken,
    projectNames,
  );
  if (!statsMap) return cards;

  return cards.map((c) => {
    if (!c.hackatimeProject) return c;
    const stat = statsMap.get(c.hackatimeProject);
    if (!stat) return c;
    const hours = Math.floor(stat.totalSeconds / 3600);
    return {
      ...c,
      topLanguage: stat.topLanguage || null,
      ...(hours > 0 ? { hackatimeHours: hours } : {}),
    };
  });
}
