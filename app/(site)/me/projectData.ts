import type { ProjectCardData, SubmissionStatus } from "./ProjectCard";
import { getRepoMeta } from "@/lib/github";
import { getLinkedAccount } from "@/lib/hackatime";
import { getProjectStatsMap } from "@/lib/hackatime";
import { asLapseEvidence } from "@/lib/journal-lapse";

/**
 * The Prisma project row shape from the /me pages' shared query (project +
 * journal entries + latest submission), mapped to the client card's data type.
 */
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
    ariDecision: string | null;
    // Set only when the Unified push refused an APPROVED submission. Surfaces on
    // the card so an approved project cannot read as finished while the
    // programme has no record of it in Unified.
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
    ariDecision: p.submissions[0]?.ariDecision ?? null,
    unifiedError: p.submissions[0]?.unifiedError ?? null,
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
 * lib/github.ts). Never rejects: a repo without a usable URL, or a GitHub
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
    // The card's hours are the sum over its linked projects, matching what a
    // submission or journal claim on this project reserves.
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
      hackatimeHours: Math.floor(total / 3600),
    };
  });
}
