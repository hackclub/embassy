import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { imagePublicBase, resolvePublicImageUrl } from "@/lib/r2-public-url";
import { fetchWithTimeout } from "@/lib/http";
import { fetchPinnedUrl, type FetchLike } from "@/lib/avatar";
import {
  formatFraudReview,
  lapseLinkList,
  type UnifiedFraudReview,
} from "@/lib/unifiedThesisSections";
import { decryptPIIFields, USER_PII_FIELDS } from "@/lib/encryption";
import { isUploadPrefix, uploadPrefixes } from "@/lib/upload-prefixes";
import { getLinkedAccount } from "@/lib/hackatime";
import { fetchCountedRanges } from "@/lib/countedRanges";
import { reviewedLinks, takeBackShipLinks } from "@/lib/shipLinks";
import { splitPreferredName } from "@/lib/split-preferred-name";
import { isPubliclyRoutableHost } from "@/lib/public-host";
import { findDoubleDip, isEmbassyEntry, type DoubleDipMatch } from "@/lib/double-dip";
import { judgeDoubleDip } from "@/lib/double-dip-new-hours";
import { auditLog } from "@/lib/audit";
import { projectTrackIsHardware } from "@/lib/project-track";
import { journalForUnified, type ShipJournal } from "@/lib/journalForUnified";
import { journalTracking } from "@/lib/unifiedJournal";
import { platformHolding, platformLabel } from "@/lib/review-platform";
import {
  ARI_ACTOR,
  lockSubmissionUser,
  reverseSubmissionCredits,
} from "@/lib/submission-accounting";

function opsTableId(): string {
  const id = (process.env.UNIFIED_SUBMISSIONS_TABLE_ID ?? "").trim();
  if (!id) {
    throw new Error(
      "UNIFIED_SUBMISSIONS_TABLE_ID is not set. The Unified push carries name, email, date of birth " +
        "and full postal address, so the destination table must be named explicitly rather than " +
        "defaulted. Set it in .env or turn FEATURE_UNIFIED off.",
    );
  }
  return id;
}

function flagOn(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

export function isUnifiedEnabled(): boolean {
  return (
    flagOn(process.env.FEATURE_UNIFIED) &&
    Boolean(process.env.UNIFIED_AIRTABLE_API_KEY) &&
    Boolean(process.env.UNIFIED_AIRTABLE_BASE_ID)
  );
}

export function calculateAge(birthdate: Date, now = new Date()): number {
  let age = now.getUTCFullYear() - birthdate.getUTCFullYear();
  const m = now.getUTCMonth() - birthdate.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < birthdate.getUTCDate())) age -= 1;
  return age;
}

const BLANK_STRINGS = new Set(["null", "undefined", "nan", "n/a"]);

export function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "string") {
    const t = value.trim().toLowerCase();
    return t === "" || BLANK_STRINGS.has(t);
  }
  if (typeof value === "number") return Number.isNaN(value);
  return false;
}

export function repoReadmeUrl(codeUrl: string | null): string | null {
  const trimmed = (codeUrl ?? "").trim();
  if (isBlank(trimmed)) return null;
  return `${trimmed.replace(/#.*$/, "").replace(/\/+$/, "").replace(/\.git$/i, "")}#readme`;
}

export function checkProjectUrl(
  raw: string | null,
  field: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = (raw ?? "").trim();
  if (isBlank(trimmed)) return { ok: false, error: `${field} is required.` };
  const scheme = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
  const schemeName = scheme?.[1];
  if (schemeName && !/^https?$/i.test(schemeName)) {
    return {
      ok: false,
      error: `${field} must be a public http(s) URL, got "${schemeName}:".`,
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(scheme ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, error: `${field} is not a valid URL: "${trimmed}".` };
  }
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: `${field} must not embed credentials ("user:password@"), got "${trimmed}". Post the URL without the login part.`,
    };
  }
  if (!parsed.hostname.includes(".")) {
    return { ok: false, error: `${field} needs a real domain, got "${trimmed}".` };
  }
  const host = parsed.hostname.toLowerCase();
  if (!isPubliclyRoutableHost(host)) {
    return {
      ok: false,
      error:
        `${field} must be reachable from the public internet, but "${host}" is a private or ` +
        `reserved address. A Unified reviewer cannot open it. If the project really is only on ` +
        `your LAN, put it somewhere publicly reachable first.`,
    };
  }
  return { ok: true, url: parsed.toString() };
}

export { isPubliclyRoutableHost };
const STILL_IMAGE_EXTENSIONS = new Set([
  "webp",
  "png",
  "jpg",
  "jpeg",
  "avif",
  "heic",
  "heif",
]);
const REFUSED_SCREENSHOT_EXTENSIONS = new Set([
  "gif",
  "mp4",
  "mov",
  "webm",
  "avi",
  "m4v",
  "mkv",
]);

const UPLOAD_HINT = `Upload it from the project's image picker (${uploadPrefixes.join(", ")}).`;

export function checkScreenshotUpload(
  raw: string | null,
): { ok: true; filename: string } | { ok: false; error: string } {
  const trimmed = (raw ?? "").trim();
  if (isBlank(trimmed)) return { ok: false, error: "Screenshot is required." };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: `Screenshot is not a valid URL: "${trimmed}". ${UPLOAD_HINT}` };
  }
  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      error: `Screenshot must be an https URL, got "${parsed.protocol}" in "${trimmed}".`,
    };
  }
  const base = imagePublicBase();
  if (!base) {
    return {
      ok: false,
      error:
        "Screenshot cannot be verified: this deployment has no image host configured. Set R2_PUBLIC_URL (or AUTH_URL, which derives it) and re-run the push.",
    };
  }
  let baseUrl: URL;
  try {
    baseUrl = new URL(base);
  } catch {
    return {
      ok: false,
      error: `Screenshot cannot be verified: the configured image host "${base}" is not a valid URL. Fix R2_PUBLIC_URL and re-run the push.`,
    };
  }
  if (parsed.origin !== baseUrl.origin) {
    return {
      ok: false,
      error: `Screenshot must be an image this program uploaded, but "${trimmed}" is hosted elsewhere (expected ${baseUrl.origin}). ${UPLOAD_HINT}`,
    };
  }
  const basePath = baseUrl.pathname.replace(/\/+$/, "");
  if (!parsed.pathname.startsWith(`${basePath}/`)) {
    return {
      ok: false,
      error: `Screenshot must live under the image host's upload path (${basePath}/<prefix>/<user>/<file>), got "${trimmed}". ${UPLOAD_HINT}`,
    };
  }
  const segments = parsed.pathname
    .slice(basePath.length + 1)
    .split("/")
    .filter((segment) => segment.length > 0);
  let decoded: string[];
  try {
    decoded = segments.map((segment) => decodeURIComponent(segment));
  } catch {
    return {
      ok: false,
      error: `Screenshot URL has an undecodable path: "${trimmed}". ${UPLOAD_HINT}`,
    };
  }
  if (decoded.length !== 3 || !isUploadPrefix(decoded[0])) {
    return {
      ok: false,
      error: `Screenshot must be an Embassy upload (${uploadPrefixes.join("/")}/<user>/<file>), got "${trimmed}". ${UPLOAD_HINT}`,
    };
  }
  const filename = decoded[2]!;
  const dot = filename.lastIndexOf(".");
  if (dot <= 0 || dot === filename.length - 1) {
    return {
      ok: false,
      error: `Screenshot "${filename}" has no file extension, so its type cannot be checked (the Unified guidelines reject anything that is not a still image). ${UPLOAD_HINT}`,
    };
  }
  const ext = filename.slice(dot + 1).toLowerCase();
  if (REFUSED_SCREENSHOT_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `Screenshot cannot be ${ext === "gif" ? "an animated GIF" : `a video file ("${ext}")`}. The Unified guidelines require a still image. ${UPLOAD_HINT}`,
    };
  }
  if (!STILL_IMAGE_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `Screenshot must be a still image (.${[...STILL_IMAGE_EXTENSIONS].join(", .")}), got ".${ext}". ${UPLOAD_HINT}`,
    };
  }
  return { ok: true, filename };
}

export interface UnifiedFinalInput {
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  birthdate: Date | null;
  verificationStatus: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressPostal: string | null;
  addressCountry: string | null;
  codeUrl: string | null;
  playableUrl: string | null;
  journalUrl: string | null;
  journalHours?: number | null;
  aiDeclaration?: string | null;
  shipJournal?: ShipJournal | null;
  reviewedOnEmbassy?: boolean;
  reviewedOn?: string;
  screenshotUrl: string | null;
  description: string | null;
  githubUsername: string | null;
  discoverySource: string | null;
  discoveryDetail: string | null;
  hackatimeUid: string | null;
  hackatimeProjects: string[];
  hackatimeRanges: HackatimeRanges | null;
  reviewerHackatimeProjects: string | null;
  technicalFeatures: string | null;
  claimedHours: number | null;
  approvedHours: number | null;
  deflationReason: string | null;
  doubleDipYsws: string | null;
  doubleDipMatchedOn: string | null;
  doubleDipJustification?: string | null;
  yswsEligible: boolean | null;
  ageOverrideJustification: string | null;
  hoursReasoning: string | null;
  additionalJustification: string | null;
  hoursJustification?: string | null;
  duplicateJustification?: string | null;
  ageJustification?: string | null;
  lapseLinks?: string | null;
  fraudReview?: UnifiedFraudReview | null;
  teammates?: UnifiedTeammate[];
  reshipBaselineHours?: number | null;
  earlierRecordIds?: string[];
}

export type UnifiedTeammate = {
  name: string;
  approvedHours: number | null;
  hackatimeUid: string | null;
  recordId: string | null;
};

const DISCOVERY_LABELS: Record<string, string> = {
  slack: "Hack Club Slack",
  email: "Email",
  friend: "A friend",
  other: "Other",
};

export function formatDiscovery(
  source: string | null,
  detail: string | null,
): string | null {
  if (isBlank(source)) return null;
  const key = source!.trim();
  const label = DISCOVERY_LABELS[key] ?? key;
  if (!isBlank(detail)) {
    return `${label}: ${detail!.trim()}`;
  }
  return label;
}

export type UnifiedFields = Record<string, unknown>;

export type HackatimeRange = { first: string; last: string };

export type HackatimeRanges =
  | { ok: true; ranges: Map<string, HackatimeRange> }
  | { ok: false; error: string };

const RANGE_COLUMN = "Justification - Hackatime Project Name(s) + Date Range(s)";
const hoursEpsilon = 0.05;

function formatUtcDate(value: string): string | null {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  const d = new Date(parsed);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
}

export function formatHackatimeRanges(
  names: string[],
  ranges: Map<string, HackatimeRange> | null,
): { value: string | null; missing: string[] } {
  const missing: string[] = [];
  const parts: string[] = [];
  for (const name of names) {
    const range = ranges?.get(name);
    if (!range) {
      missing.push(name);
      continue;
    }
    const first = formatUtcDate(range.first);
    const last = formatUtcDate(range.last);
    if (!first || !last) {
      missing.push(name);
      continue;
    }
    parts.push(`${name} ${first}-${last}`);
  }
  return missing.length > 0 ? { value: null, missing } : { value: parts.join(", "), missing };
}

export function buildHackatimeRangeValue(
  names: string[],
  result: HackatimeRanges | null,
): { ok: true; value: string } | { ok: false; error: string } {
  if (result && !result.ok) return { ok: false, error: result.error };
  const formatted = formatHackatimeRanges(names, result?.ok ? result.ranges : null);
  if (formatted.value === null) {
    return {
      ok: false,
      error:
        `Hackatime did not return a date range for ${formatted.missing.join(", ")}, so this ` +
        `submission cannot go to Unified. The ${RANGE_COLUMN} column asks for one entry per ` +
        `project with its own start and end, and the push will not write a bare name list or ` +
        `the tracking start date in place of a missing end, because a spot-checker verifies ` +
        `those dates against Hackatime and a wrong one is a rejection with our name on it. ` +
        `Check that the project is not archived and that the name matches exactly, then ` +
        `re-run the push.`,
    };
  }
  return { ok: true, value: formatted.value };
}

function formatHours(hours: number): string {
  return String(Math.round(hours * 100) / 100);
}

function deflationCut(
  claimedHours: number | null,
  approvedHours: number,
): number | null {
  if (claimedHours == null || !Number.isFinite(claimedHours)) return null;
  const cut = claimedHours - approvedHours;
  return cut >= hoursEpsilon ? cut : null;
}

const airtableTextLimit = 100_000;

function journalTrackingOf(
  input: UnifiedFinalInput,
  hackatimeRangeValue: string | null,
  room?: number,
): string | null {
  return journalTracking(
    {
      hasHackatime: !isBlank(hackatimeRangeValue),
      reviewedIn: input.reviewedOnEmbassy
        ? "in Embassy's review panel"
        : `in ${input.reviewedOn ?? "Ari"}`,
      journalUrl: isBlank(input.journalUrl) ? null : input.journalUrl,
      journalHours: (input.shipJournal ? input.shipJournal.repoHours : input.journalHours) ?? null,
      sections: input.shipJournal?.sections ?? [],
      embassy: input.shipJournal?.embassy ?? null,
      trackingNote: input.shipJournal?.trackingNote ?? null,
      isUpdate: input.reshipBaselineHours != null,
    },
    room,
  );
}

function hoursSummary(input: {
  hackatimeRangeValue: string | null;
  claimedHours: number | null;
  approvedHours: number;
  journalHours?: number | null;
}): string {
  const approved = `${formatHours(input.approvedHours)} hours approved.`;
  if (input.claimedHours == null || !Number.isFinite(input.claimedHours)) return approved;
  const journal = Math.max(0, input.journalHours ?? 0);
  const journalHours = `${formatHours(journal)} hours in their build journal`;
  if (isBlank(input.hackatimeRangeValue)) {
    return journal > 0 ? `The maker reported ${journalHours}; ${approved}` : approved;
  }
  if (journal > 0) {
    return (
      `Hackatime tracked ${formatHours(input.claimedHours - journal)} hours and the maker ` +
      `reported ${journalHours}, ${formatHours(input.claimedHours)} hours in total; ${approved}`
    );
  }
  return `Hackatime tracked ${formatHours(input.claimedHours)} hours; ${approved}`;
}

function teammateList(teammates: UnifiedTeammate[]): string {
  return teammates
    .map((teammate) => {
      const details = [
        teammate.approvedHours != null
          ? `${formatHours(teammate.approvedHours)} hours approved`
          : null,
        !isBlank(teammate.hackatimeUid) ? `Hackatime ID ${teammate.hackatimeUid}` : null,
        !isBlank(teammate.recordId) ? `record ${teammate.recordId}` : null,
      ].filter(Boolean);
      return details.length > 0 ? `${teammate.name} (${details.join(", ")})` : teammate.name;
    })
    .join("; ");
}

export function formatTeamNote(input: {
  makerName: string;
  hackatimeUid: string | null;
  teammates: UnifiedTeammate[];
}): string {
  const own = !isBlank(input.hackatimeUid)
    ? `tracked on their own Hackatime account (ID ${input.hackatimeUid!.trim()})`
    : `approved for their own work`;
  return (
    `Team project built by ${input.teammates.length + 1} makers. This record is for ` +
    `${input.makerName} only: the hours above are theirs, ${own}, and no teammate's time is ` +
    `included. The team shipped once and was reviewed once, so the technical features and ` +
    `reviewer notes in this justification describe the shared project. Teammate records: ` +
    `${teammateList(input.teammates)}.`
  );
}

export function formatDuplicateJustification(input: {
  makerName: string;
  approvedHours: number;
  hackatimeUid: string | null;
  teammates: UnifiedTeammate[];
}): string {
  const own = !isBlank(input.hackatimeUid)
    ? ` they tracked on Hackatime ID ${input.hackatimeUid!.trim()}`
    : ` approved for their own work`;
  return (
    `Team project: ${input.teammates.length + 1} makers built this together, so each maker ` +
    `has their own record with the same Code URL. This record is for ${input.makerName} and ` +
    `approves only the ${formatHours(input.approvedHours)} hours${own}. Teammate records: ` +
    `${teammateList(input.teammates)}. Each record covers a different person's hours, so no ` +
    `work is counted twice.`
  );
}

export function formatReshipJustification(input: {
  makerName: string;
  approvedHours: number;
  baselineHours: number;
  earlierRecordIds: string[];
}): string {
  const earlier =
    input.earlierRecordIds.length > 0
      ? ` (${input.earlierRecordIds.length === 1 ? "record" : "records"} ${input.earlierRecordIds.join(", ")})`
      : "";
  return (
    `Update to earlier work: this project was already approved for ${input.makerName} and has ` +
    `an earlier record with the same Code URL${earlier} covering ${formatHours(input.baselineHours)} ` +
    `hours. The maker kept building, confirmed significant progress and shipped it again, and ` +
    `it was reviewed again. This record approves only the ${formatHours(input.approvedHours)} ` +
    `new hours tracked since the earlier approval, so no work is counted twice.`
  );
}

export function formatOverrideHoursJustification(input: {
  hackatimeRangeValue: string | null;
  hackatimeUid: string | null;
  technicalFeatures: string | null;
  claimedHours: number | null;
  approvedHours: number;
  deflationReason: string | null;
  hoursReasoning: string | null;
  additionalJustification: string | null;
  hoursJustification?: string | null;
  duplicateJustification?: string | null;
  ageJustification?: string | null;
  lapseLinks?: string | null;
  fraudReview?: UnifiedFraudReview | null;
  journalHours?: number | null;
  trackingMethod?: string | null;
  aiDeclaration?: string | null;
  teamNote?: string | null;
}): string {
  const sections: string[] = [];
  if (!isBlank(input.hackatimeRangeValue)) {
    sections.push(
      `[HACKATIME PROJECT NAME(S) AND DATE RANGE(S)]\n${input.hackatimeRangeValue!.trim()}`,
    );
  }
  if (!isBlank(input.hackatimeUid)) {
    sections.push(`[SUBMITTER HACKATIME ID]\n${input.hackatimeUid!.trim()}`);
  }
  sections.push(`[HOURS]\n${hoursSummary(input)}`);
  if (!isBlank(input.teamNote)) {
    sections.push(`[TEAM PROJECT]\n${input.teamNote!.trim()}`);
  }
  if (!isBlank(input.technicalFeatures)) {
    sections.push(`[SPECIFIC TECHNICAL FEATURES]\n${input.technicalFeatures!.trim()}`);
  }
  if (!isBlank(input.hoursJustification)) {
    sections.push(`[HOURS JUSTIFICATION]\n${input.hoursJustification!.trim()}`);
  }
  if (!isBlank(input.deflationReason)) {
    const cut = deflationCut(input.claimedHours, input.approvedHours);
    const lead =
      cut === null
        ? ""
        : `Deflated from ${formatHours(input.claimedHours!)} hours to ` +
          `${formatHours(input.approvedHours)} hours.\n`;
    sections.push(
      `[DEFLATION JUSTIFICATION]\n${lead}${input.deflationReason!.trim()}`,
    );
  }
  const fraudReview = formatFraudReview(input.fraudReview);
  if (fraudReview) sections.push(`[FRAUD REVIEW]\n${fraudReview}`);
  const lapseLinks = lapseLinkList(input.lapseLinks);
  if (lapseLinks.length > 0) sections.push(`[LAPSE LINKS]\n${lapseLinks.join("\n")}`);
  if (!isBlank(input.aiDeclaration)) {
    // one line, so maker text cannot pose as a reviewer section
    const declared = input.aiDeclaration!.replace(/\s+/g, " ").trim().slice(0, 500);
    sections.push(`[AI USAGE (DECLARED BY THE MAKER)]\n${declared}`);
  }
  if (!isBlank(input.trackingMethod)) {
    sections.push(`[ALTERNATE TRACKING METHOD]\n${input.trackingMethod}`);
  }
  if (!isBlank(input.duplicateJustification)) {
    sections.push(`[DUPLICATE JUSTIFICATION]\n${input.duplicateJustification!.trim()}`);
  }
  if (!isBlank(input.ageJustification)) {
    sections.push(`[AGE JUSTIFICATION]\n${input.ageJustification!.trim()}`);
  }
  if (!isBlank(input.hoursReasoning)) {
    sections.push(`[HOURS REASONING]\n${input.hoursReasoning!.trim()}`);
  }
  if (!isBlank(input.additionalJustification)) {
    sections.push(`[ADDITIONAL JUSTIFICATION]\n${input.additionalJustification!.trim()}`);
  }
  return sections.join("\n\n");
}

export async function checkCodeUrlPublic(
  raw: string,
  deps?: { fetchImpl?: FetchLike },
): Promise<{ ok: true } | { ok: false; error: string }> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: `Code URL is not a valid URL: "${raw}".` };
  }

  const isGitHub = url.hostname === "github.com" || url.hostname.endsWith(".github.com");
  const target = isGitHub ? `https://api.github.com/repos${githubRepoPath(url)}` : raw;

  // SSRF guard: resolve and pin the hostname before dialling, so a githubUrl
  // like 169.254.169.254.nip.io is refused and each redirect is re-pinned.
  let res: Response | null;
  try {
    res = await fetchPinnedUrl(target, {
      method: isGitHub ? "GET" : "HEAD",
      headers: isGitHub
        ? { accept: "application/vnd.github+json", "user-agent": "ysws-unified-preflight" }
        : { "user-agent": "ysws-unified-preflight" },
      timeoutMs: 5000,
      fetchImpl: deps?.fetchImpl,
    });
  } catch {
    return { ok: true };
  }
  if (!res) return { ok: true };
  if (res.status === 404 || res.status === 401 || res.status === 403) {
    return {
      ok: false,
      error:
        `Code URL is not publicly accessible -- ${url.hostname} answered ${res.status} to an ` +
        `unauthenticated request, which is what a private or deleted repository looks like. ` +
        `Unified spot-check #11 is "Code URL broken or not publicly accessible" and Ari records ` +
        `no commits for a private repo, so the submission would reach Unified with no evidence ` +
        `behind it. Make "${raw}" public (or move the code somewhere public) and re-run the push.`,
    };
  }
  return { ok: true };
}

function githubRepoPath(url: URL): string {
  const [owner, repo] = url.pathname.replace(/^\/+|\/+$/g, "").split("/");
  if (!owner || !repo) return "/invalid";
  return `/${owner}/${repo.replace(/\.git$/, "")}`;
}

export function buildUnifiedFields(
  input: UnifiedFinalInput,
): { ok: true; fields: UnifiedFields } | { ok: false; error: string } {
  const missing: string[] = [];
  if (isBlank(input.email)) missing.push("Email");
  if (isBlank(input.firstName)) missing.push("First Name");
  if (isBlank(input.lastName)) missing.push("Last Name");
  if (!input.birthdate) missing.push("Birthday");
  if (isBlank(input.playableUrl)) missing.push("Playable URL");
  if (isBlank(input.codeUrl)) missing.push("Code URL");
  if (isBlank(input.screenshotUrl)) missing.push("Screenshot");
  if (isBlank(input.description)) missing.push("Description");
  if (isBlank(input.addressLine1)) missing.push("Address (Line 1)");
  if (isBlank(input.addressCity)) missing.push("City");
  if (isBlank(input.addressState)) missing.push("State / Province");
  if (isBlank(input.addressPostal)) missing.push("ZIP / Postal Code");
  if (isBlank(input.addressCountry)) missing.push("Country");
  if (missing.length > 0) {
    return { ok: false, error: `Required fields missing: ${missing.join(", ")}` };
  }

  const codeUrl = checkProjectUrl(input.codeUrl, "Code URL");
  if (!codeUrl.ok) return { ok: false, error: codeUrl.error };
  const playableUrl = checkProjectUrl(input.playableUrl, "Playable URL");
  if (!playableUrl.ok) return { ok: false, error: playableUrl.error };
  if (input.verificationStatus !== "verified") {
    return {
      ok: false,
      error:
        "HCA identity is not verified. Complete Hack Club verification and sign in again.",
    };
  }
  const age = calculateAge(input.birthdate!);
  if (age < 13) {
    return {
      ok: false,
      error: `Applicant age ${age} is below the minimum of 13. HCA data is final; no override exists.`,
    };
  }
  if (isBlank(input.technicalFeatures)) {
    return {
      ok: false,
      error:
        `Ari sent no technical assessment for this submission, so it cannot go to Unified. ` +
        `"Justification - Specific Technical Features" is a required column on the YSWS Project ` +
        `Submission table (the ops Airtable base) and the downstream automation renders it ` +
        `unguarded, so a blank one arrives at Unified as a heading with nothing under it. It has ` +
        `to be the reviewer's own words: every other YSWS program puts a reviewer's assessment ` +
        `there, and fines have gone out over justifications that were not specific technical ` +
        `work. The project description is the wrong filler here, it is already in the record and ` +
        `it is what "insufficient to justify the claimed hours" reads like. Get the assessment ` +
        `recorded against the review in Ari (ask in #hq-ari), then re-run the push. Filling the ` +
        `Airtable column by hand will not help, the next push refuses on the same gap.`,
    };
  }
  if (
    input.approvedHours == null ||
    !Number.isFinite(input.approvedHours) ||
    input.approvedHours < 0
  ) {
    return {
      ok: false,
      error:
        `Ari approved this submission without an hour count, so "Optional - Override Hours Spent" ` +
        `would reach Unified empty. That column is what the reviewer signed off and what credits ` +
        `were paid on. Get the approved hours recorded against the review in Ari (ask the Ari ` +
        `team), then re-run the push.`,
    };
  }
  const deflated = deflationCut(input.claimedHours, input.approvedHours) !== null;
  if (deflated && isBlank(input.deflationReason) && (input.journalHours ?? 0) > 0) {
    input.deflationReason =
      `The reviewer approved fewer hours than the maker reported after reading the build ` +
      `journal against the repository.`;
  } else if (deflated && isBlank(input.deflationReason)) {
    // ari sends no reason when it deducts ai coding time on its own
    input.deflationReason =
      `Ari automatically credited the AI-assisted coding time in the ` +
      `${formatHours(input.claimedHours!)} Hackatime hours at the 1/3 rate from the YSWS ` +
      `guidelines, leaving ${formatHours(input.approvedHours)} hours. The reviewer recorded no ` +
      `separate deflation reason, so this is the automatic justification.`;
  }
  const ageJustification = isBlank(input.ageJustification)
    ? input.ageOverrideJustification
    : input.ageJustification;
  if (age > 18 && isBlank(ageJustification)) {
    return {
      ok: false,
      error:
        `Applicant is ${age}, so the Unified "over 18 at review" override applies. ` +
        `Fill "Optional - Override Age Justification" on this submission's row in the ` +
        `YSWS Project Submission table (the ops Airtable base), then re-run the push. ` +
        `Do not edit the birthdate, HCA data is final.`,
    };
  }
  const screenshot = checkScreenshotUpload(input.screenshotUrl);
  if (!screenshot.ok) return { ok: false, error: screenshot.error };

  if (input.yswsEligible === false) {
    return {
      ok: false,
      error:
        `Hack Club Accounts says this maker is not YSWS-eligible, so they cannot be shipped a ` +
        `reward even if the record is approved. Both verification_status and ysws_eligible must be ` +
        `true. Do not edit the flag here -- correct it in Hack Club Accounts first, then re-run ` +
        `the push.`,
    };
  }

  if (
    input.doubleDipYsws &&
    isBlank(input.doubleDipJustification) &&
    isBlank(input.duplicateJustification)
  ) {
    return {
      ok: false,
      error:
        `This project's ${input.doubleDipMatchedOn === "demo_url" ? "demo URL" : "code URL"} ` +
        `already appears in the Unified database via ${input.doubleDipYsws}. Unified rejects a ` +
        `duplicate outright unless it is a team project, an update to earlier work, or an ` +
        `approved cross-program submission -- it is not a "needs changes" verdict, so it is not ` +
        `worth risking. If any of those apply, fill "Optional - Override Duplicate Justification" ` +
        `on this submission's row in the YSWS Project Submission table (the ops Airtable base), ` +
        `then re-run the push. If it is genuinely new work, check the URLs differ from that entry.`,
    };
  }
  const fields: UnifiedFields = {
    "First Name": input.firstName,
    "Last Name": input.lastName,
    Email: input.email,
    Birthday: input.birthdate!.toISOString().slice(0, 10),
    "Address (Line 1)": input.addressLine1,
    ...(!isBlank(input.addressLine2) ? { "Address (Line 2)": input.addressLine2 } : {}),
    City: input.addressCity,
    "State / Province": input.addressState,
    "ZIP / Postal Code": input.addressPostal,
    Country: input.addressCountry,
    "Code URL": codeUrl.url,
    "Playable URL": playableUrl.url,
    Description: input.description,
    Screenshot: [{ url: input.screenshotUrl, filename: screenshot.filename }],
  };
  const hackatimeNames = [...new Set(input.hackatimeProjects.map((n) => n.trim()).filter(Boolean))];
  let hackatimeRangeValue: string | null = null;
  if (hackatimeNames.length > 0 || !isBlank(input.reviewerHackatimeProjects)) {
    let value: string;
    if (!isBlank(input.reviewerHackatimeProjects)) {
      value = input.reviewerHackatimeProjects!.trim();
    } else {
      const range = buildHackatimeRangeValue(hackatimeNames, input.hackatimeRanges);
      if (!range.ok) return { ok: false, error: range.error };
      value = range.value;
    }
    hackatimeRangeValue = value;
    fields[RANGE_COLUMN] = value;
  }
  if (!isBlank(input.hackatimeUid)) {
    fields["Justification - Submitter Hackatime ID"] = input.hackatimeUid;
  }
  if (!isBlank(input.technicalFeatures)) {
    fields["Justification - Specific Technical Features"] = input.technicalFeatures!.trim();
  }
  if (!isBlank(input.deflationReason)) {
    fields["Justification - Deflation Justification"] = input.deflationReason!.trim();
  }
  const teammates = input.teammates ?? [];
  const makerName = `${input.firstName ?? ""} ${input.lastName ?? ""}`.trim();
  const duplicateReasons = [
    input.reshipBaselineHours != null
      ? formatReshipJustification({
          makerName,
          approvedHours: input.approvedHours!,
          baselineHours: input.reshipBaselineHours,
          earlierRecordIds: input.earlierRecordIds ?? [],
        })
      : null,
    teammates.length > 0
      ? formatDuplicateJustification({
          makerName,
          approvedHours: input.approvedHours!,
          hackatimeUid: input.hackatimeUid,
          teammates,
        })
      : null,
    input.doubleDipJustification ?? null,
    isBlank(input.duplicateJustification) ? null : input.duplicateJustification!.trim(),
  ].filter((reason) => reason !== null);
  const duplicateText = duplicateReasons.length > 0 ? duplicateReasons.join("\n\n") : null;
  if (duplicateText) {
    fields["Optional - Override Duplicate Justification"] = duplicateText;
  }
  if (!isBlank(input.ageJustification)) {
    fields["Optional - Override Age Justification"] = input.ageJustification!.trim();
  }
  if (!isBlank(input.hoursJustification)) {
    fields["Justification - Additional Justification"] = input.hoursJustification!.trim();
  }
  const lapseLinks = lapseLinkList(input.lapseLinks);
  if (lapseLinks.length > 0) {
    fields["Justification - Lapse Links, comma-separated"] = lapseLinks.join(", ");
  }
  fields["Optional - Override Hours Spent"] = Math.round(input.approvedHours! * 100) / 100;
  const justification = {
    hackatimeRangeValue,
    hackatimeUid: input.hackatimeUid,
    technicalFeatures: input.technicalFeatures,
    claimedHours: input.claimedHours,
    approvedHours: input.approvedHours!,
    deflationReason: input.deflationReason,
    hoursReasoning: input.hoursReasoning,
    journalHours: input.journalHours,
    aiDeclaration: input.aiDeclaration,
    additionalJustification: input.additionalJustification,
    hoursJustification: input.hoursJustification,
    duplicateJustification: duplicateText,
    ageJustification: isBlank(input.ageJustification)
      ? age > 18
        ? input.ageOverrideJustification
        : null
      : input.ageJustification,
    lapseLinks: input.lapseLinks,
    fraudReview: input.fraudReview,
    teamNote:
      teammates.length > 0
        ? formatTeamNote({ makerName, hackatimeUid: input.hackatimeUid, teammates })
        : null,
  };
  const withoutEntries = formatOverrideHoursJustification({
    ...justification,
    trackingMethod: journalTrackingOf(input, hackatimeRangeValue, 0),
  });
  const trackingMethod = journalTrackingOf(
    input,
    hackatimeRangeValue,
    airtableTextLimit - withoutEntries.length,
  );
  if (trackingMethod) {
    fields["Justification - Alternate Tracking Method"] = trackingMethod;
  }
  fields["Optional - Override Hours Spent Justification"] = formatOverrideHoursJustification({
    ...justification,
    trackingMethod,
  });
  if (!isBlank(input.githubUsername)) {
    fields["GitHub Username"] = input.githubUsername;
  }
  const discovery = formatDiscovery(input.discoverySource, input.discoveryDetail);
  if (discovery) {
    fields["How did you hear about this?"] = discovery;
  }
  return { ok: true, fields };
}

export async function airtableRequest(
  method: string,
  path: string,
  body?: unknown,
): Promise<{
  records?: Array<{ id: string; fields?: Record<string, unknown> }>;
  id?: string;
  fields?: Record<string, unknown>;
}> {
  const key = process.env.UNIFIED_AIRTABLE_API_KEY!;
  const base = process.env.UNIFIED_AIRTABLE_BASE_ID!;
  const retryable = new Set([429, 500, 502, 503, 504]);
  const MAX_ATTEMPTS = 5;
  for (let attempt = 1; ; attempt++) {
    const res = await fetchWithTimeout(
      `https://api.airtable.com/v0/${encodeURIComponent(base)}/${encodeURIComponent(path)}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
        ...(method === "POST" || method === "PATCH" ? { typecast: true } : {}),
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    if (res.ok) {
      return (await res.json()) as { records: Array<{ id: string }> };
    }
    let detail = "";
    try {
      const data = (await res.json()) as { error?: { message?: string } };
      detail = data?.error?.message ?? "";
    } catch {
    }
    if (!retryable.has(res.status) || attempt >= MAX_ATTEMPTS) {
      throw new Error(`Airtable ${res.status}: ${detail || res.statusText}`);
    }
    const retryAfter = Number(res.headers.get("retry-after"));
    const wait = Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter * 1000
      : 250 * 2 ** (attempt - 1);
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

function isMissingAirtableRecord(error: unknown, recordId: string): boolean {
  return (
    error instanceof Error &&
    error.message.startsWith("Airtable 422:") &&
    error.message.includes(`Record ID ${recordId} does not exist in this table`)
  );
}

export type UnifiedPushResult =
  | {
      ok: true;
      recordId: string;
      updated: boolean;
      replacedRecordId?: string;
    }
  | { ok: false; error: string };

export const PENDING_UNIFIED_WHERE = {
  status: "ACCEPTED",
  ariPhase: "reviewed",
  ariDecision: "approved",
  unifiedSentAt: null,
  unifiedClaimedAt: null,
  user: { bannedAt: null },
  OR: [{ projectId: null }, { project: { flaggedAt: null } }],
} satisfies Prisma.SubmissionWhereInput;

async function rejectDoubleDip(
  submissionId: string,
  dip: DoubleDipMatch,
  requirement: string,
): Promise<string> {
  const ysws = dip.ysws ?? "another YSWS";
  const matchedOn = dip.matchedOn === "demo_url" ? "demo URL" : "code URL";
  const error =
    `Double-dip: this project's ${matchedOn} already appears in an approved ${ysws} ` +
    `submission, so it cannot also be claimed here. ${requirement} Its stamps were reversed and ` +
    `it was not pushed to Unified.`;

  await prisma.$transaction(
    async (tx) => {
      const current = await tx.submission.findUnique({
        where: { id: submissionId },
        select: { userId: true, projectId: true },
      });
      if (!current) return;

      await lockSubmissionUser(tx, current.userId);
      const submission = await tx.submission.findUnique({
        where: { id: submissionId },
      });
      if (!submission) return;

      if (current.projectId) {
        await tx.project.updateMany({
          where: { id: current.projectId },
          data: {
            doubleDipYsws: dip.ysws,
            doubleDipMatchedOn: dip.matchedOn,
            doubleDipCheckedAt: new Date(),
          },
        });
      }

      if (
        submission.status === "REJECTED" &&
        submission.creditsAwarded === null
      ) {
        return;
      }

      if (submission.creditsAwarded !== null && submission.creditsAwarded > 0) {
        await reverseSubmissionCredits(
          tx,
          submission,
          ARI_ACTOR,
          `credits for double-dip submission "${submission.title}" (already approved in ${ysws})`,
        );
      }

      await takeBackShipLinks(tx, submission);
      await tx.submission.update({
        where: { id: submission.id },
        data: {
          status: "REJECTED",
          creditsAwarded: null,
          reviewedById: null,
          reviewedAt: new Date(),
          reviewReason: error.slice(0, 2000),
          unifiedError: error.slice(0, 2000),
          unifiedClaimedAt: null,
        },
      });

      await auditLog(
        {
          entityType: "Submission",
          entityId: submission.id,
          action: "SUBMISSION_DOUBLE_DIP_REJECTED",
          actor: ARI_ACTOR.id,
          actorType: ARI_ACTOR.actorType,
          beforeValue: {
            status: submission.status,
            creditsAwarded: submission.creditsAwarded,
          },
          afterValue: {
            status: "REJECTED",
            creditsAwarded: null,
            ysws: dip.ysws,
            matchedOn: dip.matchedOn,
          },
          description: `Rejected submission "${submission.title}" at Unified push: already approved in ${ysws}`,
        },
        tx,
      );
    },
    { isolationLevel: "ReadCommitted" },
  );

  return error;
}

export async function pushFinalSubmission(
  submissionId: string,
): Promise<UnifiedPushResult> {
  const fail = async (
    error: string,
    opts?: { releaseClaim?: boolean },
  ): Promise<UnifiedPushResult> => {
    await prisma.submission.updateMany({
      where: { id: submissionId },
      data: {
        unifiedError: error.slice(0, 2000),
        ...(opts?.releaseClaim ? { unifiedClaimedAt: null } : {}),
      },
    });
    return { ok: false, error };
  };

  if (!isUnifiedEnabled()) return fail("Unified handoff is not configured.");
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      user: true,
      project: {
        select: {
          description: true,
          githubUrl: true,
          demoUrl: true,
          journalUrl: true,
          track: true,
          thumbnailUrl: true,
          aiDeclaration: true,
          flaggedAt: true,
          doubleDipYsws: true,
          doubleDipMatchedOn: true,
        },
      },
    },
  });
  if (!submission) return fail("Submission not found.");
  if (submission.status !== "ACCEPTED") {
    return fail("Only ACCEPTED finals go to the YSWS Project Submission table.");
  }
  const heldBecause = submission.user.bannedAt
    ? "the maker is banned"
    : submission.project?.flaggedAt
      ? "the project is flagged"
      : null;
  if (heldBecause) {
    const refusal = `Not pushed to Unified: ${heldBecause}.`;
    await auditLog({
      entityType: "Submission",
      entityId: submission.id,
      action: "UNIFIED_PUSH_REFUSED",
      actor: "unified",
      actorType: "SYSTEM",
      afterValue: { reason: heldBecause },
      description: `${refusal} Submission "${submission.title}" stays out of the YSWS Project Submission table.`,
    });
    return fail(refusal);
  }
  const maker = await decryptPIIFields(submission.user, USER_PII_FIELDS);
  if (submission.ariPhase !== "reviewed" || submission.ariDecision !== "approved") {
    return fail(
      `Not an Ari approval (ariPhase="${submission.ariPhase ?? "none"}", ` +
        `ariDecision="${submission.ariDecision ?? "none"}"), so this submission cannot go to the ` +
        `YSWS Project Submission table: a status of ACCEPTED is not a decision. Embassy forwards ` +
        `only what Ari approved. If Ari did approve it, set the status back to SUBMITTED (it ` +
        `refuses to settle an ACCEPTED row) and run: bun run settle:approved ${submissionId}` +
        `, then re-run the push.`,
    );
  }
  const teamRows = submission.projectId
    ? await prisma.submission.findMany({
        where: {
          projectId: submission.projectId,
          userId: { not: submission.userId },
          status: "ACCEPTED",
        },
        orderBy: { userId: "asc" },
        select: {
          ariApprovedHours: true,
          hackatimeHours: true,
          hackatimeSourceUid: true,
          unifiedAirtableRecordId: true,
          unifiedSentAt: true,
          user: { select: { displayName: true } },
        },
      })
    : [];
  const projectRows = submission.projectId
    ? await prisma.submission.findMany({
        where: {
          // counted ships can sit on a deleted project this one was made again from
          OR: [{ projectId: submission.projectId }, { id: { in: submission.countedShipIds } }],
        },
        select: { id: true, userId: true, unifiedAirtableRecordId: true, unifiedSentAt: true },
      })
    : [];
  // the code url is shared by the whole project, so an embassy entry for it is
  // our own once any ship of this project (this one, a teammate, any status) has a record
  const ownRecordExists =
    Boolean(submission.unifiedAirtableRecordId || submission.unifiedSentAt) ||
    projectRows.some((row) => row.unifiedAirtableRecordId || row.unifiedSentAt);
  const isOwnRecord = (match: DoubleDipMatch): boolean =>
    ownRecordExists && isEmbassyEntry(match.ysws);
  const links = reviewedLinks(submission, submission.project);
  const foreignDips = (
    await findDoubleDip({
      codeUrl: submission.project?.githubUrl ?? null,
      demoUrl: links.demoUrl,
    })
  ).filter((match) => !isOwnRecord(match));
  const [dip] = foreignDips;
  let doubleDipJustification: string | null = null;
  let newHoursCap: number | null = null;
  if (dip) {
    const verdict = await judgeDoubleDip(submission, foreignDips);
    if (verdict.allowed) {
      doubleDipJustification = verdict.justification;
      newHoursCap = verdict.newHours;
    } else {
      try {
        return { ok: false, error: await rejectDoubleDip(submissionId, dip, verdict.error) };
      } catch (e) {
        return fail(
          `Double-dip: this project already appears in an approved ${dip.ysws ?? "another YSWS"} ` +
            `submission, but the rejection could not be recorded (${e instanceof Error ? e.message : "unknown error"}). No Unified push was attempted.`,
        );
      }
    }
  }

  if (submission.creditsAwarded === null) {
    return fail(
      `Ari approved this submission but no credits were awarded (creditsAwarded is empty), ` +
        `so the award did not settle and it cannot go to Unified. Set the status back to ` +
        `SUBMITTED and settle it: bun run settle:approved ${submissionId}, then re-run the push.`,
    );
  }
  const hardware = projectTrackIsHardware(submission.project?.track);
  // a ship timed by its embassy entries had no journal link when it shipped
  const journalUrl =
    hardware && submission.measuredJournalSeconds == null
      ? (submission.journalUrl ?? submission.project?.journalUrl ?? null)
      : null;
  // hardware has nothing to play, so its readme stands in for the demo
  const demoUrl = links.demoUrl;
  const playableUrl =
    hardware && isBlank(demoUrl) ? repoReadmeUrl(submission.project?.githubUrl ?? null) : demoUrl;
  const hasHackatimeSource =
    Boolean(submission.hackatimeSourceUid) &&
    submission.hackatimeSourceProjects.filter(Boolean).length > 0 &&
    Boolean(submission.hackatimeSourceStartDate);
  const shipJournal = hardware ? await journalForUnified(submission) : null;
  const hasJournal = Boolean(journalUrl) || (shipJournal?.embassy?.entries.length ?? 0) > 0;
  if (!hasHackatimeSource && hardware && submission.hackatimeWaived && !hasJournal) {
    return fail(
      "This hardware submission shipped without Hackatime and has no build journal, so " +
        "nothing shows how the approved hours were reached. It counts no journal entries on " +
        "Embassy, so add the journal.md link from the maker's GitHub repo to the project, then " +
        "re-run the push. " +
        `Record id: ${submissionId}.`,
    );
  }
  if (!hasHackatimeSource && !(hardware && submission.hackatimeWaived && hasJournal)) {
    return fail(
      "This submission needs its original Hackatime source verified before it goes to " +
        "Unified. Set the Hackatime source UID, at least one Hackatime source project and the " +
        "tracking start date on the submission, then re-run the push. " +
        `Record id: ${submissionId}.`,
    );
  }

  let storedRecordId = submission.unifiedAirtableRecordId;
  let staleRecordId: string | null = null;

  const readAgeOverride = async (): Promise<{
    value: string | null;
    missingRecordId: string | null;
  }> => {
    if (!storedRecordId) return { value: null, missingRecordId: null };
    try {
      const rec = await airtableRequest(
        "GET",
        `${opsTableId()}/${storedRecordId}`,
      );
      const value = rec?.fields?.["Optional - Override Age Justification"];
      return {
        value: typeof value === "string" && value.trim() ? value : null,
        missingRecordId: null,
      };
    } catch (e) {
      return {
        value: null,
        missingRecordId: isMissingAirtableRecord(e, storedRecordId)
          ? storedRecordId
          : null,
      };
    }
  };

  // the reviewer's project list is written for the lead; a teammate's record
  // lists the projects on their own hackatime account
  const reviewerHackatimeProjects = submission.teamLeadSubmissionId
    ? null
    : submission.ariHackatimeProjects;

  let rangedProjects = submission.hackatimeSourceProjects;
  const readHackatimeRanges = async (): Promise<HackatimeRanges | null> => {
    if (!isBlank(reviewerHackatimeProjects)) return null;
    const uid = submission.hackatimeSourceUid;
    const startDate = submission.hackatimeSourceStartDate;
    const projects = submission.hackatimeSourceProjects.filter(Boolean);
    if (!uid || !startDate || projects.length === 0) return null;
    let token: string | null = null;
    try {
      const linked = await getLinkedAccount(submission.userId);
      token = linked?.accessToken ?? null;
    } catch {
    }
    if (!token) {
      return {
        ok: false,
        error:
          `Hackatime gave us no date range for ${projects.join(", ")} because this maker's ` +
          `Hackatime token could not be read, so "Justification - Hackatime Project Name(s) + ` +
          `Date Range(s)" cannot be written honestly. Re-link Hackatime from the maker's ` +
          `profile page, then re-run the push. Do not fill the column by hand, the next push ` +
          `refuses on the same gap.`,
      };
    }
    const counted = await fetchCountedRanges(token, uid, projects, startDate, submission);
    rangedProjects = counted.names;
    return counted.result;
  };

  const [hackatimeRanges, ageOverrideRead] = await Promise.all([
    readHackatimeRanges(),
    readAgeOverride(),
  ]);
  const ageOverride = ageOverrideRead.value;
  if (ageOverrideRead.missingRecordId) {
    staleRecordId = ageOverrideRead.missingRecordId;
    storedRecordId = null;
  }

  const nameParts = splitPreferredName(
    submission.user.displayName,
    maker.firstName,
    maker.lastName,
  );

  const reviewedHours = submission.ariApprovedHours ?? submission.hackatimeHours;
  const cappedHours =
    newHoursCap !== null && reviewedHours != null && reviewedHours > newHoursCap
      ? {
          approvedHours: newHoursCap,
          deflationReason: [
            submission.ariDeflationReason,
            `Hours capped at the ${newHoursCap} hours of new tracked time since the earlier submission.`,
          ]
            .filter((part) => !isBlank(part))
            .join(" "),
        }
      : { approvedHours: reviewedHours, deflationReason: submission.ariDeflationReason };
  const countedSeconds = shipJournal?.embassySeconds ?? 0;
  const embassySeconds =
    countedSeconds > 0 ? countedSeconds : (submission.measuredJournalSeconds ?? 0);
  const journalHours =
    submission.journalHours ??
    (hardware && submission.hackatimeWaived && embassySeconds > 0 ? embassySeconds / 3600 : null);
  const platform = platformHolding(submission);
  // the stored match can be about a demo link another ship brought in
  const staleDemoMatch =
    submission.project?.doubleDipMatchedOn === "demo_url" &&
    links.demoUrl !== submission.project.demoUrl;
  const input = {
    email: submission.user.email,
    firstName: nameParts?.firstName ?? maker.firstName,
    lastName: nameParts?.lastName ?? maker.lastName,
    birthdate: submission.user.birthdate,
    verificationStatus: submission.user.verificationStatus,
    addressLine1: maker.addressLine1,
    addressLine2: maker.addressLine2,
    addressCity: maker.addressCity,
    addressState: maker.addressState,
    addressPostal: maker.addressPostal,
    addressCountry: maker.addressCountry,
    codeUrl: submission.project?.githubUrl ?? null,
    playableUrl,
    journalUrl,
    screenshotUrl: resolvePublicImageUrl(links.thumbnailUrl) ?? null,
    description: submission.description ?? submission.project?.description ?? null,
    githubUsername: submission.user.hackatimeGithubUsername,
    discoverySource: submission.user.discoverySource,
    discoveryDetail: submission.user.discoveryDetail,
    hackatimeUid: submission.hackatimeSourceUid,
    hackatimeProjects: rangedProjects,
    hackatimeRanges,
    reviewerHackatimeProjects,
    technicalFeatures: submission.ariTechnicalFeatures,
    claimedHours:
      journalHours != null
        ? (submission.hackatimeHours ?? 0) + journalHours
        : submission.hackatimeHours,
    journalHours,
    shipJournal,
    aiDeclaration: submission.project?.aiDeclaration ?? null,
    // paying a held ship clears the reviewer, so a saved journal no platform has is ours too
    reviewedOnEmbassy:
      submission.reviewedById != null || (submission.journalMarkdown != null && platform === null),
    ...(platform ? { reviewedOn: platformLabel(platform) } : {}),
    approvedHours: cappedHours.approvedHours,
    deflationReason: cappedHours.deflationReason,
    doubleDipYsws:
      (ownRecordExists && isEmbassyEntry(submission.project?.doubleDipYsws ?? null)) ||
      staleDemoMatch
        ? null
        : (submission.project?.doubleDipYsws ?? null),
    doubleDipMatchedOn: submission.project?.doubleDipMatchedOn ?? null,
    doubleDipJustification,
    yswsEligible: submission.user.yswsEligible,
    ageOverrideJustification: ageOverride,
    hoursReasoning: submission.ariHoursReasoning,
    additionalJustification: submission.ariAdditionalJustification,
    hoursJustification: submission.ariHoursJustification,
    duplicateJustification: submission.ariDuplicateJustification,
    ageJustification: submission.ariAgeJustification,
    lapseLinks: [submission.ariLapseLinks, ...(shipJournal?.lapseLinks ?? [])]
      .filter((link) => !isBlank(link))
      .join("\n"),
    fraudReview: {
      outcome: submission.ariFraudOutcome,
      trustScore: submission.ariFraudReviewTrustScore,
      note: submission.ariFraudNote,
      creditedHours: submission.ariFraudCreditedHours,
      claimedHours: submission.ariFraudClaimedHours,
    },
    reshipBaselineHours: submission.reshipBaselineHours,
    earlierRecordIds: projectRows
      .filter((row) => row.userId === submission.userId && row.id !== submission.id)
      .flatMap((row) => (row.unifiedAirtableRecordId ? [row.unifiedAirtableRecordId] : [])),
    teammates: teamRows.map((teammate) => ({
      name:
        teammate.user.displayName?.trim() || "an unnamed teammate",
      approvedHours: teammate.ariApprovedHours ?? teammate.hackatimeHours,
      hackatimeUid: teammate.hackatimeSourceUid,
      recordId: teammate.unifiedAirtableRecordId,
    })),
  };
  const built = buildUnifiedFields(input);
  if (!built.ok) {
    if (
      !storedRecordId &&
      built.error.includes("Optional - Override Age Justification")
    ) {
      const seeded = buildUnifiedFields({
        ...input,
        ageOverrideJustification: "awaiting",
      });
      if (seeded.ok) {
        try {
          const created = await airtableRequest("POST", opsTableId(), {
            records: [{ fields: seeded.fields }],
          });
          const newId = created.records?.[0]?.id ?? null;
          if (newId) {
            await prisma.submission.updateMany({
              where: { id: submissionId },
              data: { unifiedAirtableRecordId: newId },
            });
            return fail(
              `${built.error} Row ${newId} has been created so you have somewhere to write it. ` +
                `It stays at 1–Pending Submission and nothing has gone to Unified.`,
            );
          }
        } catch {
          return fail(built.error);
        }
      }
    }
    return fail(built.error);
  }

  const codePublic = await checkCodeUrlPublic(
    submission.project?.githubUrl ?? "",
  );
  if (!codePublic.ok) return fail(codePublic.error);

  const wonClaim = await prisma.submission.updateMany({
    where: { id: submissionId, unifiedClaimedAt: null },
    data: { unifiedClaimedAt: new Date() },
  });
  if (wonClaim.count !== 1) {
    const settled = await prisma.submission.findUnique({
      where: { id: submissionId },
      select: { unifiedAirtableRecordId: true },
    });
    if (settled?.unifiedAirtableRecordId) {
      return { ok: true, recordId: settled.unifiedAirtableRecordId, updated: false };
    }
    return fail("Another Unified push is already in flight for this submission.");
  }

  try {
    const currentRecordId =
      (
        await prisma.submission.findUnique({
          where: { id: submissionId },
          select: { unifiedAirtableRecordId: true },
        })
      )?.unifiedAirtableRecordId ?? null;
    let recordId =
      staleRecordId && currentRecordId === staleRecordId ? null : currentRecordId;
    let updated = false;
    if (recordId) {
      try {
        await airtableRequest("PATCH", opsTableId(), {
          records: [{ id: recordId, fields: built.fields }],
        });
        updated = true;
      } catch (e) {
        if (!isMissingAirtableRecord(e, recordId)) throw e;
        staleRecordId = recordId;
        recordId = null;
      }
    }
    if (!recordId) {
      const created = await airtableRequest("POST", opsTableId(), {
        records: [{ fields: built.fields }],
      });
      recordId = created.records?.[0]?.id ?? null;
      if (!recordId) {
        return fail("Airtable did not return a record ID. Nothing was created downstream; re-run the push once Airtable is healthy.", { releaseClaim: true });
      }
      const stampError = await (async () => {
        try {
          const stamped = await prisma.submission.updateMany({
            where: { id: submissionId },
            data: { unifiedAirtableRecordId: recordId },
          });
          return stamped.count === 1 ? null : `matched ${stamped.count} rows`;
        } catch (e) {
          return e instanceof Error ? e.message : String(e);
        }
      })();
      if (stampError) {
        return fail(
          `Airtable created record ${recordId}, but its ID could not be saved on this submission (${stampError.slice(0, 200)}). ` +
            `Do NOT just re-push: check the YSWS Project Submission table for ${recordId}, then either set ` +
            `Submission.unifiedAirtableRecordId to ${recordId} or delete that Airtable record, and re-run the push.`,
          { releaseClaim: true },
        );
      }
    }
    const finalized = await prisma.submission.updateMany({
      where: { id: submissionId, unifiedAirtableRecordId: recordId },
      data: {
        unifiedError: null,
        unifiedSentAt: new Date(),
        unifiedClaimedAt: null,
      },
    });
    if (finalized.count !== 1) {
      return fail(
        `The Airtable record for this push (${recordId}) is no longer the one recorded on the submission. ` +
          `Reconcile the YSWS Project Submission table and re-run the push.`,
        { releaseClaim: true },
      );
    }
    return {
      ok: true,
      recordId,
      updated,
      ...(staleRecordId ? { replacedRecordId: staleRecordId } : {}),
    };
  } catch (e) {
    return fail(
      e instanceof Error ? e.message.slice(0, 500) : "Unified push failed.",
      { releaseClaim: true },
    );
  }
}

export type UnifiedRemoveResult =
  | { ok: true; removed: boolean; recordId?: string }
  | { ok: false; error: string };

export async function removeFromUnified(
  submissionId: string,
): Promise<UnifiedRemoveResult> {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { unifiedAirtableRecordId: true },
  });
  if (!submission) return { ok: false, error: "Submission not found." };
  const recordId = submission.unifiedAirtableRecordId;
  if (!recordId) return { ok: true, removed: false };
  if (!isUnifiedEnabled()) {
    return { ok: false, error: "Unified handoff is not configured." };
  }
  try {
    await airtableRequest("DELETE", `${opsTableId()}/${recordId}`);
  } catch (e) {
    if (!isMissingAirtableRecord(e, recordId)) {
      return {
        ok: false,
        error: e instanceof Error ? e.message.slice(0, 500) : "Airtable delete failed.",
      };
    }
  }
  await prisma.submission.update({
    where: { id: submissionId },
    data: {
      unifiedAirtableRecordId: null,
      unifiedSentAt: null,
      unifiedError: null,
      unifiedClaimedAt: null,
    },
  });
  return { ok: true, removed: true, recordId };
}
