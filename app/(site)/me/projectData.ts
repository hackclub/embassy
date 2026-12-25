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
  journalUrl: string | null;
  hackatimeProjects: string[];
  // every member's linked Hackatime names for this project
  hackatimeClaims?: { userId: string; name: string }[];
  unclaimedSeconds: number;
  aiDeclaration: string | null;
  thumbnailUrl: string | null;
  zineUrl: string | null;
  track: string;
  members?: {
    id: string;
    userId: string;
    role: string;
    user: { slackId: string | null };
  }[];
  submissions: {
    status: SubmissionStatus;
    reviewReason: string | null;
    hackatimeHours: number | null;
    ariSendError: string | null;
    creditsAwarded: number | null;
    zineBonus?: boolean;
    ariDecision: string | null;
    ariPhase: string | null;
    unifiedError: string | null;
  }[];
};

export function toProjectCardData(
  row: ProjectRow,
  viewerUserId?: string,
): ProjectCardData {
  const latest = row.submissions[0];
  const settled =
    latest?.status === "SUBMITTED" || latest?.status === "ACCEPTED";
  const namesByUser = new Map<string, string[]>();
  for (const claim of row.hackatimeClaims ?? []) {
    const names = namesByUser.get(claim.userId) ?? [];
    if (!names.includes(claim.name)) names.push(claim.name);
    namesByUser.set(claim.userId, names);
  }
  // the owner's convenience array is legacy-only; every member reads their own
  // claims, so collaborators never inherit the owner's linked projects
  const hackatimeProjects = namesByUser.get(viewerUserId ?? "")?.length
    ? (namesByUser.get(viewerUserId ?? "") ?? [])
    : (row.members ?? []).some(
          (member) => member.userId === viewerUserId && member.role === "OWNER",
        )
      ? row.hackatimeProjects
      : [];
  // card data carries each member's linked names so live hours can be read per
  // member later; hours are null until attachHackatimeHours fills them in
  const members = (row.members ?? []).map((member) => ({
    id: member.id,
    userId: member.userId,
    role: member.role,
    slackId: member.user.slackId,
    displayName: "a member",
    avatarUrl: member.user.slackId
      ? avatarProxyUrl(
          member.user.slackId,
          slackAvatarUrl(member.user.slackId) ?? "",
        )
      : null,
    claimNames: namesByUser.get(member.userId) ?? [],
    hours: null as number | null,
  }));
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    githubUrl: row.githubUrl,
    demoUrl: row.demoUrl,
    journalUrl: row.journalUrl,
    hackatimeProjects,
    aiDeclaration: row.aiDeclaration,
    thumbnailUrl: row.thumbnailUrl,
    zineUrl: row.zineUrl,
    track: normalizeProjectTrack(row.track),
    submissionStatus: latest?.status ?? null,
    reviewReason: latest?.reviewReason ?? null,
    hackatimeHours: settled ? (latest?.hackatimeHours ?? null) : null,
    ariSendError: latest?.ariSendError ?? null,
    creditsAwarded: latest?.creditsAwarded ?? null,
    zineBonus: latest?.zineBonus ?? false,
    ariDecision: latest?.ariDecision ?? null,
    ariPhase: latest?.ariPhase ?? null,
    unifiedError: latest?.unifiedError ?? null,
    members,
    viewerHours: null,
    teamHours: null,
    viewerIsOwner:
      viewerUserId != null &&
      (row.members ?? []).some(
        (member) => member.userId === viewerUserId && member.role === "OWNER",
      ),
  };
}

export async function attachSlackNames(
  cards: ProjectCardData[],
): Promise<ProjectCardData[]> {
  const slackIds = [
    ...new Set(
      cards
        .flatMap((card) => card.members ?? [])
        .flatMap((member) => member.slackId ?? []),
    ),
  ];
  if (slackIds.length === 0) return cards;
  const nameBySlackId = new Map<string, string>();
  await Promise.all(
    slackIds.map(async (slackId) => {
      const name = await fetchSlackDisplayName(slackId);
      if (name) nameBySlackId.set(slackId, name);
    }),
  );
  return cards.map((card) => ({
    ...card,
    members: (card.members ?? []).map((member) => ({
      ...member,
      displayName: member.slackId
        ? (nameBySlackId.get(member.slackId) ?? "a member")
        : "a member",
    })),
  }));
}

export async function attachGithubMeta(
  cards: ProjectCardData[],
): Promise<ProjectCardData[]> {
  return Promise.all(
    cards.map(async (card) => {
      const meta = await getRepoMeta(card.githubUrl);
      return meta ? { ...card, github: meta } : card;
    }),
  );
}

export async function attachHackatimeHours(
  cards: ProjectCardData[],
  viewerUserId: string,
): Promise<ProjectCardData[]> {
  const namesByUser = new Map<string, Set<string>>();
  for (const card of cards) {
    for (const member of card.members ?? []) {
      const claimNames = member.claimNames ?? [];
      if (claimNames.length === 0) continue;
      const names = namesByUser.get(member.userId) ?? new Set<string>();
      for (const name of claimNames) names.add(name);
      namesByUser.set(member.userId, names);
    }
  }
  const secondsByUser = new Map<string, Map<string, number> | null>();
  await Promise.all(
    [...namesByUser].map(async ([userId, names]) => {
      const linked = await getLinkedAccount(userId);
      if (!linked) {
        secondsByUser.set(userId, null);
        return;
      }
      const read = await readTrackedTime(linked.accessToken, [...names], YSWS_START_DATE, {
        secondsOnly: true,
      });
      secondsByUser.set(userId, read.kind === "ok" ? read.seconds : null);
    }),
  );
  const hoursFor = (userId: string, names: string[]) => {
    const seconds = secondsByUser.get(userId);
    if (names.length === 0 || !seconds) return null;
    return (
      Math.round((names.reduce((sum, name) => sum + (seconds.get(name) ?? 0), 0) / 3600) * 100) /
      100
    );
  };

  return Promise.all(
    cards.map(async (card) => {
      const members: NonNullable<ProjectCardData["members"]> = (
        card.members ?? []
      ).map((member) => ({ ...member, hours: null }));
      for (const member of members) {
        const hours = hoursFor(member.userId, member.claimNames ?? []);
        if (hours != null) member.hours = hours;
      }
      const viewerHours =
        members.find((member) => member.userId === viewerUserId)?.hours ?? null;
      const teamHours = members.some((member) => member.hours != null)
        ? Math.round(
            members.reduce((sum, member) => sum + (member.hours ?? 0), 0) * 100,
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
