import { escapeMrkdwn } from "@/lib/slack";

export const CAMPAIGN_MESSAGE_MAX_LENGTH = 2800;

export const CAMPAIGN_VARIABLES = [
  { token: "{name}", label: "Preferred name", example: "Sam" },
  { token: "{projectTitle}", label: "Most recent project title", example: "Emoji City" },
  { token: "{projectCount}", label: "Number of projects", example: "2" },
  { token: "{journalCount}", label: "Number of journal entries", example: "5" },
  { token: "{daysSinceSignup}", label: "Days since they signed up", example: "12" },
] as const;

export type CampaignRecipientContext = {
  name: string;
  projectTitle?: string | null;
  projectCount: number;
  journalCount: number;
  daysSinceSignup: number;
};

const TOKEN_RE = /\{(name|projectTitle|projectCount|journalCount|daysSinceSignup)\}/g;

const KNOWN_TOKENS = new Set<string>(
  CAMPAIGN_VARIABLES.map((variable) => variable.token),
);

export function renderCampaignMessage(
  template: string,
  context: CampaignRecipientContext,
): string {
  const tokens: Record<string, string> = {
    name: context.name,
    projectTitle: context.projectTitle ?? "your project",
    projectCount: String(context.projectCount),
    journalCount: String(context.journalCount),
    daysSinceSignup: String(context.daysSinceSignup),
  };
  return template.replace(TOKEN_RE, (whole, token: string) => {
    const value = tokens[token] ?? "";
    return token === "name" || token === "projectTitle"
      ? escapeMrkdwn(value)
      : value;
  });
}

export function campaignMessageProblems(message: string): string[] {
  const problems: string[] = [];
  const trimmed = message.trim();
  if (!trimmed) problems.push("The message is empty.");
  if (trimmed.length > CAMPAIGN_MESSAGE_MAX_LENGTH) {
    problems.push(
      `The message is ${trimmed.length} characters; Slack allows at most ${CAMPAIGN_MESSAGE_MAX_LENGTH}.`,
    );
  }
  const unknownTokens = [...message.matchAll(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g)]
    .map((match) => `{${match[1]}}`)
    .filter((token) => !KNOWN_TOKENS.has(token));
  const unknown = [...new Set(unknownTokens)];
  if (unknown.length > 0) {
    problems.push(
      `Unknown variable${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}`,
    );
  }
  return problems;
}

export function renderCampaignBlocks<T>(
  blocks: T,
  context: CampaignRecipientContext,
): T {
  return renderBlockStrings(blocks, context) as T;
}

function renderBlockStrings(
  value: unknown,
  context: CampaignRecipientContext,
): unknown {
  if (typeof value === "string") return renderCampaignMessage(value, context);
  if (Array.isArray(value)) {
    return value.map((item) => renderBlockStrings(item, context));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        renderBlockStrings(item, context),
      ]),
    );
  }
  return value;
}

export const SEGMENT_LABELS: Record<string, string> = {
  ALL: "Everyone",
  NEVER_STARTED: "Never started",
  PROJECT_NO_JOURNAL: "Project, no journals",
  JOURNALING_NO_SHIP: "Journaling, not shipped",
  SHIPPED: "Shipped",
  REJECTED: "Rejected",
  LAPSED: "Lapsed",
};

export const SEGMENT_DESCRIPTIONS: Record<string, string> = {
  ALL: "Everyone eligible for outreach, across all segments.",
  NEVER_STARTED:
    "Signed up, but never created a project or written a journal entry.",
  PROJECT_NO_JOURNAL:
    "Created at least one project, but has never journaled about it.",
  JOURNALING_NO_SHIP:
    "Has a project and at least one journal entry, but has never shipped.",
  SHIPPED: "Has at least one project that was accepted and shipped.",
  REJECTED:
    "Had a project rejected, and has never shipped anything accepted.",
  LAPSED:
    "Joined at least 30 days ago and has had no activity for 30 days. Never shipped.",
};

export type Segment =
  | "NEVER_STARTED"
  | "PROJECT_NO_JOURNAL"
  | "JOURNALING_NO_SHIP"
  | "SHIPPED"
  | "REJECTED"
  | "LAPSED";

export const ALL_SEGMENT = "ALL";

export type CampaignAudience = Segment | typeof ALL_SEGMENT;

export type SegmentSelection = (Segment | typeof ALL_SEGMENT)[];

export function expandSegments(selection: SegmentSelection): Segment[] {
  if (selection.length === 0) return [];
  if (selection.includes(ALL_SEGMENT)) return [...SEGMENTS];
  return SEGMENTS.filter((segment) => selection.includes(segment));
}

export function segmentLabels(values: readonly (Segment | typeof ALL_SEGMENT)[]): string[] {
  const expanded = expandSegments([...values]);
  return expanded.map((segment) => SEGMENT_LABELS[segment] ?? segment);
}

export function audienceRowsForSegments(
  selection: SegmentSelection,
  grouped: Record<Segment, AudienceRow[]>,
): AudienceRow[] {
  const expanded = expandSegments(selection);
  const seen = new Set<string>();
  const rows: AudienceRow[] = [];
  for (const segment of expanded) {
    for (const row of grouped[segment]) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
    }
  }
  return rows;
}

export const SEGMENTS: Segment[] = [
  "NEVER_STARTED",
  "PROJECT_NO_JOURNAL",
  "JOURNALING_NO_SHIP",
  "SHIPPED",
  "REJECTED",
  "LAPSED",
];

export type AudienceRow = {
  id: string;
  slackId: string | null;
  createdAt: Date;
  projectCount: number;
  journalCount: number;
  shipped: boolean;
  rejected: boolean;
  lastActivityAt: Date;
};

const LAPSED_DAYS = 30;

export function classifyUser(row: AudienceRow): Segment {
  if (row.shipped) return "SHIPPED";
  if (row.rejected) return "REJECTED";
  const daysSinceSignup = daysBetween(row.createdAt, new Date());
  const daysSinceActivity = daysBetween(row.lastActivityAt, new Date());
  if (
    daysSinceSignup >= LAPSED_DAYS &&
    Math.min(daysSinceSignup, daysSinceActivity || Infinity) >= LAPSED_DAYS
  ) {
    return "LAPSED";
  }
  if (row.projectCount > 0 && row.journalCount > 0) return "JOURNALING_NO_SHIP";
  if (row.projectCount > 0) return "PROJECT_NO_JOURNAL";
  return "NEVER_STARTED";
}

export function daysBetween(start: Date, end: Date): number {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / (24 * 3600 * 1000)));
}

export function audienceBySegment(rows: AudienceRow[]): Record<Segment, AudienceRow[]> {
  const grouped: Record<Segment, AudienceRow[]> = {
    NEVER_STARTED: [],
    PROJECT_NO_JOURNAL: [],
    JOURNALING_NO_SHIP: [],
    SHIPPED: [],
    REJECTED: [],
    LAPSED: [],
  };
  for (const row of rows) {
    grouped[classifyUser(row)].push(row);
  }
  return grouped;
}

export function audienceRowsFor(
  segment: CampaignAudience,
  grouped: Record<Segment, AudienceRow[]>,
): AudienceRow[] {
  if (segment === ALL_SEGMENT) {
    return SEGMENTS.flatMap((key) => grouped[key]);
  }
  return grouped[segment];
}