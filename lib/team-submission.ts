import type { AriCollaboratorInput } from "@hackclub/ari";
import { prisma } from "@/lib/prisma";
import { getLinkedAccount } from "@/lib/hackatime";
import { YSWS_START_DATE } from "@/lib/constants";
import { hardwareJournalSeconds, shortOfMinimumJournalTime } from "@/lib/journal-lapse";
import { unclearJournalMessage } from "@/lib/journalWindow";
import { paidShipsBeforeRemake } from "@/lib/remadeProject";
import { approvedShipsOf } from "@/lib/reshipWindow";
import { measureShip } from "@/lib/shipMeasure";
import { shipperHackatimeProjects } from "@/lib/membership";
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
  approvedShips: number;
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
  chosenProjects?: string[],
): Promise<Shipper | ShipperFailure> {
  const base = { userId: member.userId, slackId: member.user.slackId, isSubmitter };
  if (!member.user.email || !member.user.slackId) {
    return {
      error:
        "Add your email and your linked Slack account to your profile before submitting.",
    };
  }

  const sourceProjects =
    chosenProjects ??
    (await shipperHackatimeProjects(prisma, project, member.userId));
  const measure = await measureShip(project, member.userId, sourceProjects);
  const waived: Shipper = {
    ...base,
    hackatimeUid: null,
    sourceProjects: [],
    source: null,
    trackedSeconds: 0,
    approvedShips: measure.approvedShips,
  };

  switch (measure.kind) {
    case "journal": {
      const shortfall = shortOfMinimumJournalTime(measure.seconds);
      if (shortfall) return { error: shortfall };
      return { ...waived, trackedSeconds: measure.seconds, timedByJournal: true };
    }
    case "unclearJournal":
      return { error: unclearJournalMessage };
    case "waived":
      return waived;
    case "unlinked":
      return { error: "Link your Hackatime account before submitting." };
    case "noProjects":
      return { error: "Add your Hackatime project link before submitting." };
    case "expired":
      return {
        error:
          "Your Hackatime link has expired. Re-link Hackatime, then submit again.",
        code: HACKATIME_EXPIRED_CODE,
      };
    case "unavailable":
      return {
        error: "Couldn't reach Hackatime to verify your hours. Try again later.",
        code: HACKATIME_UNAVAILABLE_CODE,
      };
    case "archived":
      return archivedHackatimeError(measure.names);
    case "missing":
      return missingHackatimeError(measure.names);
  }

  const shortfall = shortOfMinimumShipTime(measure.seconds);
  if (shortfall) return { error: shortfall };

  return {
    ...base,
    hackatimeUid: measure.hackatimeUid,
    sourceProjects,
    source: {
      hackatimeSourceUid: measure.hackatimeUid,
      hackatimeSourceProjects: sourceProjects,
      hackatimeSourceStartDate: YSWS_START_DATE,
    },
    trackedSeconds: measure.seconds,
    approvedShips: measure.approvedShips,
  };
}

// every member ships together; teammates already under review or paid for this
// project are left out instead of blocking the rest
export async function prepareShippers(
  project: ShipProject,
  submitterId: string,
  submitterProjects?: string[],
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
  const memberIds = members.map((member) => member.userId);
  for (const ship of await paidShipsBeforeRemake(prisma, project.id, memberIds)) {
    covered.add(ship.userId);
  }
  const teammates = members.filter(
    (member) => member.userId !== submitterId && !covered.has(member.userId),
  );

  const shippers: Shipper[] = [];
  for (const member of [submitter, ...teammates]) {
    const isSubmitter = member.userId === submitterId;
    const prepared = await prepareOne(
      project,
      member,
      isSubmitter,
      isSubmitter ? submitterProjects : undefined,
    );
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
  return row !== null || (await paidShipsBeforeRemake(tx, projectId, [userId])).length > 0;
}

// rechecks what prepareShippers read outside the transaction; a teammate's
// failure names them so the submitter knows who has to act. returns when the newest
// journal entry or clip it counts was saved
export async function assertShipperReady(
  tx: Prisma.TransactionClient,
  project: { id: string; hackatimeProjects: string[] },
  shipper: Shipper,
  assertCanBeCreated: (source: AccountingSource | null) => Promise<void>,
): Promise<Date | null> {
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
    if (
      (await approvedShipsOf(tx, project.id, shipper.userId)).length !==
      shipper.approvedShips
    ) {
      throw new SubmissionAccountingError(
        "A review just came in for this project. Refresh and submit again.",
      );
    }
    let journalNewestAt: Date | null = null;
    if (shipper.timedByJournal) {
      const journal = await hardwareJournalSeconds(shipper.userId, project.id, tx);
      journalNewestAt = journal.newestAt;
      if (journal.unclear || journal.seconds !== shipper.trackedSeconds) {
        throw new SubmissionAccountingError(
          "Your journal changed while you were submitting. Refresh and submit again.",
        );
      }
    }
    if (!currentUser?.email || !currentUser.slackId) {
      throw new SubmissionAccountingError(
        "Complete your project and profile before submitting.",
      );
    }
    await assertCanBeCreated(shipper.source);
    return journalNewestAt;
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

// mirrors measureShip's waived path so the ship bar only asks journal-only shippers for hours
export async function shipsJournalOnly(
  project: { id: string; hackatimeProjects: string[] },
  userId: string,
): Promise<boolean> {
  const sourceProjects = await shipperHackatimeProjects(prisma, project, userId);
  if (sourceProjects.length === 0) return true;
  return (await getLinkedAccount(userId)) === null;
}
