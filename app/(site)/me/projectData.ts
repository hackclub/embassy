import type { ProjectCardData, SubmissionStatus } from "./ProjectCard";
import { getRepoMeta } from "@/lib/github";
import { getLinkedAccount, readTrackedTime } from "@/lib/hackatime";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { YSWS_START_DATE } from "@/lib/constants";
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
  members?: {
    id: string;
    userId: string;
    role: string;
    user: {
      name: string | null;
      displayName: string | null;
      slackId: string | null;
    };
  }[];
  journalEntries: {
    id: string;
    title: string;
    content: string;
    entryDate: Date;
    capturedSeconds: number | null;
    imageUrls: string[];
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

export function toProjectCardData(
  p: ProjectRow,
  viewerUserId?: string,
): ProjectCardData {
  const latest = p.submissions[0];
  const settled =
    latest?.status === "SUBMITTED" || latest?.status === "ACCEPTED";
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
    submissionStatus: latest?.status ?? null,
    reviewReason: latest?.reviewReason ?? null,
    hackatimeHours: settled ? (latest?.hackatimeHours ?? null) : null,
    ariSendError: latest?.ariSendError ?? null,
    creditsAwarded: latest?.creditsAwarded ?? null,
    ariDecision: latest?.ariDecision ?? null,
    unifiedError: latest?.unifiedError ?? null,
    journalClosed: p.submissions.some((s) => s.status === "ACCEPTED"),
    journalEntries: p.journalEntries.map((e) => ({
      id: e.id,
      title: e.title,
      content: e.content,
      entryDate: e.entryDate.toISOString(),
      imageUrls: e.imageUrls,
    })),
    members: (p.members ?? []).map((m) => ({
      id: m.id,
      userId: m.userId,
      role: m.role,
      slackId: m.user.slackId,
      displayName: "a member",
    })),
    viewerIsOwner:
      viewerUserId != null &&
      (p.members ?? []).some(
        (m) => m.userId === viewerUserId && m.role === "OWNER",
      ),
  };
}

export async function attachSlackNames(
  cards: ProjectCardData[],
): Promise<ProjectCardData[]> {
  const ids = [
    ...new Set(
      cards.flatMap((c) => c.members ?? []).flatMap((m) => m.slackId ?? []),
    ),
  ];
  if (ids.length === 0) return cards;
  const names = new Map<string, string>();
  await Promise.all(
    ids.map(async (id) => {
      const name = await fetchSlackDisplayName(id);
      if (name) names.set(id, name);
    }),
  );
  return cards.map((card) => ({
    ...card,
    members: (card.members ?? []).map((m) => ({
      ...m,
      displayName: m.slackId ? (names.get(m.slackId) ?? "a member") : "a member",
    })),
  }));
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

export async function attachHackatimeHours(
  cards: ProjectCardData[],
  userId: string,
): Promise<ProjectCardData[]> {
  const names = [...new Set(cards.flatMap((c) => c.hackatimeProjects))];
  if (names.length === 0) return cards;

  const linked = await getLinkedAccount(userId);
  if (!linked) return cards;

  const read = await readTrackedTime(
    linked.accessToken,
    names,
    YSWS_START_DATE,
  );
  if (read.kind !== "ok") return cards;

  return cards.map((card) => {
    if (card.hackatimeProjects.length === 0) return card;
    if (card.hackatimeProjects.some((name) => !read.seconds.has(name))) {
      return card;
    }
    const seconds = card.hackatimeProjects.reduce(
      (sum, name) => sum + (read.seconds.get(name) ?? 0),
      0,
    );
    const hours = Math.round((seconds / 3600) * 100) / 100;
    if (
      card.submissionStatus === "SUBMITTED" ||
      card.submissionStatus === "ACCEPTED"
    ) {
      return card;
    }
    return { ...card, hackatimeHours: hours };
  });
}
