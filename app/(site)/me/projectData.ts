import type { ProjectCardData, SubmissionStatus } from "./ProjectCard";
import { getRepoMeta } from "@/lib/github";
import { getLinkedAccount, readTrackedTime } from "@/lib/hackatime";
import { fetchSlackDisplayName, slackAvatarUrl } from "@/lib/slack-avatar";
import { avatarProxyUrl } from "@/lib/avatar";
import { YSWS_START_DATE } from "@/lib/constants";
import { normalizeProjectTrack } from "@/lib/project-track";

export type ProjectRow = {
  id: string;
  title: string;
  description: string | null;
  githubUrl: string | null;
  demoUrl: string | null;
  hackatimeProjects: string[];
  // every member's linked Hackatime names for this project
  hackatimeClaims?: { userId: string; name: string }[];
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
    userId: string;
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
  const namesByUser = new Map<string, string[]>();
  for (const c of p.hackatimeClaims ?? []) {
    const names = namesByUser.get(c.userId) ?? [];
    if (!names.includes(c.name)) names.push(c.name);
    namesByUser.set(c.userId, names);
  }
  // the owner's convenience array is legacy-only; every member reads their own
  // claims, so collaborators never inherit the owner's linked projects
  const hackatimeProjects = namesByUser.get(viewerUserId ?? "")?.length
    ? (namesByUser.get(viewerUserId ?? "") ?? [])
    : (p.members ?? []).some(
          (m) => m.userId === viewerUserId && m.role === "OWNER",
        )
      ? p.hackatimeProjects
      : [];
  // card data carries each member's linked names so live hours can be read per
  // member later; hours are null until attachHackatimeHours fills them in
  const members = (p.members ?? []).map((m) => ({
    id: m.id,
    userId: m.userId,
    role: m.role,
    slackId: m.user.slackId,
    displayName: "a member",
    avatarUrl: m.user.slackId
      ? avatarProxyUrl(m.user.slackId, slackAvatarUrl(m.user.slackId) ?? "")
      : null,
    claimNames: namesByUser.get(m.userId) ?? [],
    hours: null as number | null,
  }));
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    githubUrl: p.githubUrl,
    demoUrl: p.demoUrl,
    hackatimeProjects,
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
    members,
    viewerHours: null,
    teamHours: null,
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
  const slackIds = [
    ...new Set(
      cards.flatMap((c) => c.members ?? []).flatMap((m) => m.slackId ?? []),
    ),
  ];
  if (slackIds.length === 0) return cards;
  const nameBySlackId = new Map<string, string>();
  await Promise.all(
    slackIds.map(async (id) => {
      const name = await fetchSlackDisplayName(id);
      if (name) nameBySlackId.set(id, name);
    }),
  );
  return cards.map((card) => ({
    ...card,
    members: (card.members ?? []).map((m) => ({
      ...m,
      displayName: m.slackId
        ? (nameBySlackId.get(m.slackId) ?? "a member")
        : "a member",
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
  viewerUserId: string,
): Promise<ProjectCardData[]> {
  const cache = new Map<string, number | null>();
  const hoursFor = async (userId: string, names: string[]) => {
    if (names.length === 0) return null;
    const key = `${userId}:${names.join(",")}`;
    if (cache.has(key)) return cache.get(key);
    const linked = await getLinkedAccount(userId);
    if (!linked) return null;
    const read = await readTrackedTime(
      linked.accessToken,
      names,
      YSWS_START_DATE,
    );
    if (read.kind !== "ok") return null;
    const hours =
      Math.round(
        (names.reduce((sum, n) => sum + (read.seconds.get(n) ?? 0), 0) / 3600) *
          100,
      ) / 100;
    cache.set(key, hours);
    return hours;
  };

  return Promise.all(
    cards.map(async (card) => {
      const members: NonNullable<ProjectCardData["members"]> = (
        card.members ?? []
      ).map((m) => ({ ...m, hours: null }));
      await Promise.all(
        members.map(async (m) => {
          const hours = await hoursFor(m.userId, m.claimNames ?? []);
          if (hours != null) m.hours = hours;
        }),
      );
      const viewerHours =
        members.find((m) => m.userId === viewerUserId)?.hours ?? null;
      const teamHours = members.some((m) => m.hours != null)
        ? Math.round(
            members.reduce((sum, m) => sum + (m.hours ?? 0), 0) * 100,
          ) / 100
        : null;
      const settled =
        card.submissionStatus === "SUBMITTED" ||
        card.submissionStatus === "ACCEPTED";
      return {
        ...card,
        members,
        viewerHours,
        teamHours,
        ...(settled ? {} : { hackatimeHours: viewerHours }),
      };
    }),
  );
}
