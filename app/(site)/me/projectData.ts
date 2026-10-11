import type { ProjectCardData, SubmissionStatus } from "./ProjectCard";
import { getRepoMeta } from "@/lib/github";
import { normalizeProjectTrack } from "@/lib/project-track";

export type ProjectRow = {
  id: string;
  title: string;
  description: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  hackatimeProjects: string[];
  unclaimedSeconds: number;
  aiDeclaration: string | null;
  thumbnailUrl: string | null;
  track: string;
  journalEntries: {
    id: string;
    title: string;
    content: string;
    entryDate: Date;
    capturedSeconds: number | null;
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
  // Hours register through journals only. A submitted project keeps the value
  // recorded at submit time; an unsubmitted one shows the live journaled sum so
  // it grows as entries are written.
  const journaledSeconds = p.journalEntries.reduce(
    (sum, e) => sum + (e.capturedSeconds ?? 0),
    p.unclaimedSeconds,
  );
  // A linked project with nothing claimed yet still reads as zero, not as
// nothing at all: an empty slot reads as a broken card, and "0h" is the true
// figure. Only a project with no Hackatime link has no hours to report.
const trackedHours = p.hackatimeProjects.length > 0
    ? Math.round((journaledSeconds / 3600) * 100) / 100
    : null;
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    githubUrl: p.githubUrl,
    demoUrl: p.demoUrl,
    hackatimeProjects: p.hackatimeProjects,
    aiDeclaration: p.aiDeclaration,
    thumbnailUrl: p.thumbnailUrl,
    track: normalizeProjectTrack(p.track),
    submissionStatus: p.submissions[0]?.status ?? null,
    reviewReason: p.submissions[0]?.reviewReason ?? null,
    hackatimeHours: p.submissions[0]?.hackatimeHours ?? trackedHours,
    ariSendError: p.submissions[0]?.ariSendError ?? null,
    creditsAwarded: p.submissions[0]?.creditsAwarded ?? null,
    ariDecision: p.submissions[0]?.ariDecision ?? null,
    unifiedError: p.submissions[0]?.unifiedError ?? null,
    journalClosed: p.submissions.some((s) => s.status === "ACCEPTED"),
    journalEntries: p.journalEntries.map((e) => ({
      id: e.id,
      title: e.title,
      content: e.content,
      entryDate: e.entryDate.toISOString(),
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
