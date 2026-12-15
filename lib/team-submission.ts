import type { AriCollaboratorInput } from "@hackclub/ari";
import { prisma } from "@/lib/prisma";
import { getLinkedAccount, readTrackedTime } from "@/lib/hackatime";
import { YSWS_START_DATE } from "@/lib/constants";
import {
  hardwareJournalSeconds,
  shortOfMinimumJournalTime,
} from "@/lib/journal-lapse";
import { shipperHackatimeProjects } from "@/lib/membership";
import { projectTrackIsHardware } from "@/lib/project-track";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import {
  SubmissionAccountingError,
  shortOfMinimumShipTime,
  type AccountingSource,
} from "@/lib/submission-accounting";
import type { Prisma } from "@/generated/prisma/client";
import {
  HACKATIME_EXPIRED_CODE,
  HACKATIME_UNAVAILABLE_CODE,
  archivedHackatimeError,
  missingHackatimeError,
} from "@/lib/submission-errors";

export type Shipper = {
  userId: string;
  slackId: string | null;
  isSubmitter: boolean;
  hackatimeUid: string | null;
  sourceProjects: string[];
  source: AccountingSource | null;
  trackedSeconds: number;
  timedByJournal?: boolean;
};

export type ShipperFailure = { error: string; code?: string };

type ShipProject = {
  id: string;
  hackatimeProjects: string[];
  track: string;
  journalUrl?: string | null;
};

type Member = {
  userId: string;
  user: {
    displayName: string | null;
    email: string | null;
    slackId: string | null;
  };
};

export function memberName(user: Member["user"]): string {
  return user.displayName?.trim() || "an unnamed teammate";
}

export async function teammateFailure(
  slackId: string | null,
  failure: { message?: string; error?: string; code?: string },
): Promise<ShipperFailure> {
  const slackName = await fetchSlackDisplayName(slackId);
  const who = slackName ? `Your teammate “${slackName}”` : "One of your teammates";
  return {
    ...(failure.code ? { code: failure.code } : {}),
    error: `${who} has to fix this before the team can submit: ${failure.error ?? failure.message}`,
  };
}

export function coveredStatusFilter() {
  return {
    OR: [
      { status: { not: "REJECTED" as const } },
      { creditsAwarded: { not: null } },
    ],
  };
}

async function prepareOne(
  project: ShipProject,
  member: Member,
  isSubmitter: boolean,
): Promise<Shipper | ShipperFailure> {
  const hardware = projectTrackIsHardware(project.track);
  const base = { userId: member.userId, slackId: member.user.slackId, isSubmitter };
  const waived: Shipper = {
    ...base,
    hackatimeUid: null,
    sourceProjects: [],
    source: null,
    trackedSeconds: 0,
  };

  if (!member.user.email || !member.user.slackId) {
    return {
      error:
        "Add your email and your linked Slack account to your profile before submitting.",
    };
  }

  if (hardware && !project.journalUrl) {
    const journal = await hardwareJournalSeconds(member.userId, project.id);
    if (journal.seconds > 0) {
      const shortfall = shortOfMinimumJournalTime(journal.seconds);
      if (shortfall) return { error: shortfall };
      return { ...waived, trackedSeconds: journal.seconds, timedByJournal: true };
    }
  }

  const sourceProjects = await shipperHackatimeProjects(
    prisma,
    project,
    member.userId,
  );
  if (hardware && sourceProjects.length === 0) return waived;

  const linked = await getLinkedAccount(member.userId);
  if (!linked) {
    if (hardware) return waived;
    return { error: "Link your Hackatime account before submitting." };
  }
  if (sourceProjects.length === 0) {
    return { error: "Add your Hackatime project link before submitting." };
  }

  const read = await readTrackedTime(
    linked.accessToken,
    sourceProjects,
    YSWS_START_DATE,
  );
  if (read.kind === "expired") {
    return {
      error:
        "Your Hackatime link has expired. Re-link Hackatime, then submit again.",
      code: HACKATIME_EXPIRED_CODE,
    };
  }
  if (read.kind === "unavailable") {
    return {
      error: "Couldn't reach Hackatime to verify your hours. Try again later.",
      code: HACKATIME_UNAVAILABLE_CODE,
    };
  }
  if (read.archived.length > 0) return archivedHackatimeError(read.archived);
  if (read.missing.length > 0) return missingHackatimeError(read.missing);

  const trackedSeconds = [...read.seconds.values()].reduce(
    (sum, seconds) => sum + seconds,
    0,
  );
  const shortfall = shortOfMinimumShipTime(trackedSeconds);
  if (shortfall) return { error: shortfall };

  return {
    ...base,
    hackatimeUid: linked.hackatimeUid,
    sourceProjects,
    source: {
      hackatimeSourceUid: linked.hackatimeUid,
      hackatimeSourceProjects: sourceProjects,
      hackatimeSourceStartDate: YSWS_START_DATE,
    },
    trackedSeconds,
  };
}

// every member ships together; teammates already under review or paid for this
// project are left out instead of blocking the rest
export async function prepareShippers(
  project: ShipProject,
  submitterId: string,
): Promise<{ shippers: Shipper[] } | ShipperFailure> {
  const members = await prisma.projectMember.findMany({
    where: { projectId: project.id },
    select: {
      userId: true,
      user: {
        select: { displayName: true, email: true, slackId: true },
      },
    },
    orderBy: { userId: "asc" },
  });
  const submitter = members.find((member) => member.userId === submitterId);
  if (!submitter) return { error: "Project not found." };

  const covered = new Set(
    (
      await prisma.submission.findMany({
        where: {
          projectId: project.id,
          userId: {
            in: members.map((member) => member.userId),
            not: submitterId,
          },
          ...coveredStatusFilter(),
        },
        select: { userId: true },
      })
    ).map((row) => row.userId),
  );
  const teammates = members.filter(
    (member) => member.userId !== submitterId && !covered.has(member.userId),
  );

  const shippers: Shipper[] = [];
  for (const member of [submitter, ...teammates]) {
    const isSubmitter = member.userId === submitterId;
    const prepared = await prepareOne(project, member, isSubmitter);
    if ("error" in prepared) {
      return isSubmitter
        ? prepared
        : teammateFailure(member.user.slackId, prepared);
    }
    shippers.push(prepared);
  }
  return { shippers };
}

export async function teammateAlreadyCovered(
  tx: Prisma.TransactionClient,
  projectId: string,
  userId: string,
): Promise<boolean> {
  const row = await tx.submission.findFirst({
    where: { projectId, userId, ...coveredStatusFilter() },
    select: { id: true },
  });
  return row !== null;
}

// rechecks what prepareShippers read outside the transaction; a teammate's
// failure names them so the submitter knows who has to act
export async function assertShipperReady(
  tx: Prisma.TransactionClient,
  project: { id: string; hackatimeProjects: string[] },
  shipper: Shipper,
  assertCanBeCreated: (source: AccountingSource | null) => Promise<void>,
): Promise<void> {
  try {
    const currentUser = await tx.user.findUnique({
      where: { id: shipper.userId },
      select: { email: true, slackId: true, hackatimeUid: true },
    });
    const currentProjects = await shipperHackatimeProjects(
      tx,
      project,
      shipper.userId,
    );
    const unchanged = shipper.timedByJournal
      ? true
      : shipper.source
      ? currentUser?.hackatimeUid === shipper.hackatimeUid &&
        currentProjects.length === shipper.sourceProjects.length &&
        currentProjects.every(
          (name, index) => name === shipper.sourceProjects[index],
        )
      : currentProjects.length === 0 || !currentUser?.hackatimeUid;
    if (!unchanged) {
      throw new SubmissionAccountingError(
        "Your project or Hackatime link changed. Refresh and submit again.",
      );
    }
    if (!currentUser?.email || !currentUser.slackId) {
      throw new SubmissionAccountingError(
        "Complete your project and profile before submitting.",
      );
    }
    await assertCanBeCreated(shipper.source);
  } catch (error) {
    if (shipper.isSubmitter || !(error instanceof SubmissionAccountingError))
      throw error;
    throw new SubmissionAccountingError(
      (await teammateFailure(shipper.slackId, error)).error,
    );
  }
}

export type AriCollaboratorRows =
  | { ok: true; collaborators: AriCollaboratorInput[] }
  | { ok: false; error: string };

export async function ariCollaboratorsFor(
  leadSubmissionId: string,
  maxHackatimeProjects: number,
): Promise<AriCollaboratorRows> {
  const teammates = await prisma.submission.findMany({
    where: { teamLeadSubmissionId: leadSubmissionId, status: "SUBMITTED" },
    orderBy: { userId: "asc" },
    select: {
      hackatimeSourceUid: true,
      hackatimeSourceProjects: true,
      user: {
        select: { email: true, displayName: true, slackId: true },
      },
    },
  });
  const collaborators: AriCollaboratorInput[] = [];
  for (const teammate of teammates) {
    const name = memberName(teammate.user);
    if (!teammate.user.email) {
      const slackName = await fetchSlackDisplayName(teammate.user.slackId);
      const who = slackName ? `Teammate “${slackName}”` : "A teammate";
      return {
        ok: false,
        error: `${who} has no email, so the team ship can't be sent.`,
      };
    }
    collaborators.push({
      email: teammate.user.email,
      name,
      ...(teammate.user.slackId ? { slack_id: teammate.user.slackId } : {}),
      ...(teammate.hackatimeSourceUid
        ? { hackatime_id: teammate.hackatimeSourceUid }
        : {}),
      ...(teammate.hackatimeSourceProjects.length > 0
        ? {
            hackatime_projects: teammate.hackatimeSourceProjects.slice(
              0,
              maxHackatimeProjects,
            ),
          }
        : {}),
    });
  }
  return { ok: true, collaborators };
}

// ari wants the maker listed among the collaborators on a shared ship, since journals name an author
export function withOwnerCollaborator(
  owner: AriCollaboratorInput,
  teammates: AriCollaboratorInput[],
): AriCollaboratorInput[] {
  if (teammates.length === 0) return [];
  const ownerEmail = owner.email.trim().toLowerCase();
  return [
    owner,
    ...teammates.filter(
      (teammate) => teammate.email.trim().toLowerCase() !== ownerEmail,
    ),
  ];
}

// mirrors prepareOne's waived path so the ship bar only asks journal-only shippers for hours
export async function shipsJournalOnly(
  project: { id: string; hackatimeProjects: string[] },
  userId: string,
): Promise<boolean> {
  const sourceProjects = await shipperHackatimeProjects(prisma, project, userId);
  if (sourceProjects.length === 0) return true;
  return (await getLinkedAccount(userId)) === null;
}
