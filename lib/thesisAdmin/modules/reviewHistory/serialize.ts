import type { Prisma } from "@/generated/prisma/client";
import { normalizeProjectTrack } from "@/lib/project-track";
import { resolvePublicImageUrl } from "@/lib/r2-public-url";
import { reviewedLinks } from "@/lib/shipLinks";
import { revertedReason } from "@/lib/review-webhook/shared";

export const historySelect = {
  id: true,
  title: true,
  description: true,
  url: true,
  createdAt: true,
  updatedAt: true,
  reviewedAt: true,
  reviewReason: true,
  ariPhase: true,
  ariDecision: true,
  ariApprovedHours: true,
  ariTechnicalFeatures: true,
  ariHackatimeProjects: true,
  ariDeflationReason: true,
  ariHoursReasoning: true,
  ariAdditionalJustification: true,
  hackatimeHours: true,
  hackatimeSourceProjects: true,
  shippedDemoUrl: true,
  shippedThumbnailUrl: true,
  project: {
    select: {
      description: true,
      githubUrl: true,
      demoUrl: true,
      thumbnailUrl: true,
      track: true,
      permanentlyRejectedAt: true,
    },
  },
} satisfies Prisma.SubmissionSelect;

export type HistoryRow = Prisma.SubmissionGetPayload<{
  select: typeof historySelect;
}>;

type Outcome = "approved" | "changes" | "rejected" | "reverted" | "withdrawn";

const decisions = new Set(["approved", "changes", "rejected"]);
const maxHackatimeProjects = 50;

// the only rows the export reads: finished ships decided in Ari or Thesis, never a teammate copy
export const decidedWhere: Prisma.SubmissionWhereInput = {
  teamLeadSubmissionId: null,
  OR: [{ reviewPlatform: null }, { reviewPlatform: { not: "thesis" } }],
  AND: [
    {
      OR: [
        { ariPhase: "withdrawn" },
        { ariPhase: "reviewed", ariDecision: { in: [...decisions] } },
      ],
    },
  ],
};

function outcomeOf(row: HistoryRow): Outcome | null {
  if (row.ariPhase === "withdrawn") return "withdrawn";
  if (row.ariPhase !== "reviewed" || !decisions.has(row.ariDecision ?? "")) {
    return null;
  }
  if (row.ariDecision === "changes" && row.reviewReason === revertedReason) {
    return "reverted";
  }
  return row.ariDecision as Outcome;
}

function iso(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function seconds(hours: number | null): number {
  return hours != null && Number.isFinite(hours) && hours > 0
    ? Math.round(hours * 3600)
    : 0;
}

function handbookOf(row: HistoryRow) {
  const entries = {
    hackatime_projects: row.ariHackatimeProjects,
    technical_features: row.ariTechnicalFeatures,
    deflation_reason: row.ariDeflationReason,
    hours_reasoning: row.ariHoursReasoning,
    additional_justification: row.ariAdditionalJustification,
  };
  return Object.fromEntries(
    Object.entries(entries).filter(([, value]) => value?.trim()),
  );
}

function shipOf(row: HistoryRow) {
  const { project } = row;
  const links = reviewedLinks(row, project);
  return {
    title: row.title,
    description: row.description ?? project?.description ?? row.title,
    track: normalizeProjectTrack(project?.track),
    thumbnail_url: resolvePublicImageUrl(links.thumbnailUrl) ?? null,
    authors: [],
    repo_url: project?.githubUrl ?? row.url ?? "",
    demo_url: links.demoUrl,
    hackatime_projects: row.hackatimeSourceProjects.slice(
      0,
      maxHackatimeProjects,
    ),
  };
}

function reviewFor(row: HistoryRow, decision: string, decidedAt: string) {
  const handbook = handbookOf(row);
  const approvedSeconds =
    decision === "approved" ? seconds(row.ariApprovedHours) : 0;
  const trackedSeconds = Math.max(seconds(row.hackatimeHours), approvedSeconds);
  // embassy keeps the approved total only, so all of it counts as hackatime
  const breakdown = {
    hackatime: approvedSeconds,
    journals: 0,
    lapse: 0,
    program: 0,
  };
  const note = (row.reviewReason ?? "").slice(0, 2000);
  const permanent =
    decision === "rejected" && Boolean(row.project?.permanentlyRejectedAt);
  const reviewer = { email: "", slack_id: null, name: "Ari reviewer" };
  const review = {
    note_to_maker: note,
    reviewer: null,
    audit_note: "",
    approved_minutes: Math.round(approvedSeconds / 60),
    approved_hours: Math.round((approvedSeconds / 3600) * 100) / 100,
    approved_seconds: approvedSeconds,
    minutes_breakdown: {
      ...breakdown,
      hackatime: Math.round(approvedSeconds / 60),
    },
    seconds_breakdown: breakdown,
    justification: handbook,
  };
  const stage = {
    stage: "t2",
    decision,
    permanent,
    reviewer,
    decided_at: decidedAt,
    hours: {
      tracked_seconds: trackedSeconds,
      approved_seconds: approvedSeconds,
      seconds_breakdown: breakdown,
      ai_seconds: 0,
      ai_over_third_justified: false,
    },
    justification: {
      hackatime: { user_id: null, projects: [] },
      lapse_links: [],
      alternate_tracking: [],
      technical_features: row.ariTechnicalFeatures?.trim()
        ? [row.ariTechnicalFeatures.trim()]
        : [],
      deflation_reason: row.ariDeflationReason ?? "",
      ai_justification: "",
      duplicate_justification: "",
      update_justification: "",
      age_justification: "",
      additional: row.ariAdditionalJustification?.trim()
        ? [row.ariAdditionalJustification.trim()]
        : [],
    },
    handbook,
    rules: [],
    note_to_maker: note,
    internal_note: "",
  };
  return { review, stage, permanent };
}

export function serializeHistory(row: HistoryRow) {
  const outcome = outcomeOf(row);
  if (!outcome) return null;
  const updatedAt = iso(row.reviewedAt ?? row.updatedAt);
  const decided = decisions.has(outcome);
  const detail = decided ? reviewFor(row, outcome, updatedAt) : null;
  return {
    external_id: row.id,
    version: 1,
    submitted_at: iso(row.createdAt),
    ship: shipOf(row),
    status: {
      external_id: row.id,
      version: 1,
      phase: decided ? "reviewed" : outcome,
      decision: decided ? outcome : null,
      stage: decided ? "final" : null,
      permanent: detail?.permanent ?? false,
      updated_at: updatedAt,
      review: detail?.review ?? null,
      stages: detail ? [detail.stage] : [],
      fraud: null,
    },
  };
}
