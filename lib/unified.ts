// Server-only: writes ACCEPTED finals to the YSWS Project Submission table. A
// human-run automation forwards them; Embassy never sets the Submit checkbox or
// the bridge-owned columns.

import { prisma } from "@/lib/prisma";
// From lib/lapse-links, not lib/ari: ari dynamically imports this module.
import { lapseLinksFromJournals } from "@/lib/lapse-links";
import { resolvePublicImageUrl } from "@/lib/r2-public-url";
import { fetchWithTimeout } from "@/lib/http";

const OPS_TABLE_ID = process.env.UNIFIED_SUBMISSIONS_TABLE_ID ?? "tblIZnsWz1Tj07Nnv";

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

/**
 * Age in whole years, evaluated in UTC.
 *
 * The receiving automation's rule is "over 18 *at review*", and a birthdate
 * arrives as either a UTC-midnight `Date` or the string "1990-01-01", which
 * `new Date` also reads as UTC midnight. Reading either back with *local*
 * getters shifts the calendar day backwards in every timezone behind UTC, which
 * makes `age` come out one day too small. That is not cosmetic: a submitter who
 * turns 19 tomorrow is computed as 18, so the age-override requirement is
 * skipped and the record enters Unified with no justification for an
 * over-18 applicant -- exactly the case that rule exists to catch.
 */
export function calculateAge(birthdate: Date, now = new Date()): number {
  let age = now.getUTCFullYear() - birthdate.getUTCFullYear();
  const m = now.getUTCMonth() - birthdate.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < birthdate.getUTCDate())) age -= 1;
  return age;
}

/**
 * Strings that some upstream (a JSON round-trip, a spreadsheet import, an API
 * that stringifies nulls) leaves in place of an actual value.
 *
 * Deliberately short. "NA" is Namibia and "-" can be legitimate prose, so
 * neither is treated as blank -- `addressCountry` is a real column and
 * blanking Namibia would be a far worse failure than accepting one junk cell.
 */
const BLANK_STRINGS = new Set(["null", "undefined", "nan", "n/a"]);

/**
 * True when a value counts as "not provided".
 *
 * A bare truthiness test is wrong twice over here. An empty Airtable attachment
 * field is `[]`, and `[]` is truthy, so a blank Screenshot clears a required
 * check and then ships as `[]`. And a stringified null is truthy too: in the
 * live Unified DB 42% of `github_username` values are the literal string
 * "null", so this is not hypothetical. Both would pass a `!value` test and land
 * in Unified as garbage.
 */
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

/**
 * Validates and normalises a public project URL.
 *
 * Both URL fields are free text end to end -- `ProjectForm.tsx` collects them
 * with `text()`, so no schema has ever constrained them -- which is why the
 * live Unified DB contains playable URLs like "github.com/foo/bar" (no scheme,
 * 26 records), 19 with stray leading whitespace, and two `file:///C:/Users/...`
 * local paths submitted as public demos. Normalising here means a recoverable
 * typo gets repaired on the way in, and an unrecoverable one is refused before
 * it reaches a record a spot-checker can fine.
 */
export function checkProjectUrl(
  raw: string | null,
  field: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = (raw ?? "").trim();
  if (isBlank(trimmed)) return { ok: false, error: `${field} is required.` };
  // Reject non-web schemes before normalising, so `file:///...` cannot be
  // laundered into something that merely looks like a host by prefixing it.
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
  if (!parsed.hostname.includes(".")) {
    return { ok: false, error: `${field} needs a real domain, got "${trimmed}".` };
  }
  return { ok: true, url: parsed.toString() };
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
  screenshotUrl: string | null;
  description: string | null;
  githubUsername: string | null;
  /** Welcome-question answer (slack | email | friend | other). */
  discoverySource: string | null;
  /** Free text captured when discoverySource is "other". */
  discoveryDetail: string | null;
  hackatimeUid: string | null;
  hackatimeProjects: string[];
  hackatimeStartDate: string | null;
  lapseLinks: string[];
}

// Welcome-question answers, formatted for Unified.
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
  // Append the free text when there is one.
  if (!isBlank(detail)) {
    return `${label}: ${detail!.trim()}`;
  }
  return label;
}

export type UnifiedFields = Record<string, unknown>;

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

  // "Override Hours Spent" and its justification are required by the Unified
  // guidelines but are deliberately NOT checked here: they are the reviewer's
  // approved numbers, decided in the program Airtable after Embassy hands the
  // raw submission over. Embassy has no such column and must not invent one --
  // the receiving automation gates them.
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
    // NOTE: the published guidelines state no minimum age at all -- they only
    // describe an "over 18 at review" override. This floor is a local
    // assumption, kept because it can only ever prevent a bad submission
    // (never cause one), but it should be confirmed with HQ rather than
    // described as a rule that already exists downstream.
    return {
      ok: false,
      error: `Applicant age ${age} is below the minimum of 13. HCA data is final; no override exists.`,
    };
  }
  // 19+ needs an override justification the downstream automation holds; not
  // enforced here. That gate is evaluated at review, so it is re-checked there
  // rather than frozen at submission time.
  const fields: UnifiedFields = {
    "First Name": input.firstName,
    "Last Name": input.lastName,
    Email: input.email,
    Birthday: input.birthdate!.toISOString().slice(0, 10),
    "Address (Line 1)": input.addressLine1,
    // Optional; an explicit null would clear a cell filled in downstream.
    ...(!isBlank(input.addressLine2) ? { "Address (Line 2)": input.addressLine2 } : {}),
    City: input.addressCity,
    "State / Province": input.addressState,
    "ZIP / Postal Code": input.addressPostal,
    Country: input.addressCountry,
    "Code URL": codeUrl.url,
    "Playable URL": playableUrl.url,
    Description: input.description,
    Screenshot: [{ url: input.screenshotUrl, filename: "screenshot.png" }],
  };
  if (input.hackatimeProjects.length > 0) {
    fields["Justification - Hackatime Project Name(s) + Date Range(s)"] =
      input.hackatimeStartDate
        ? `${input.hackatimeProjects.join(", ")} (tracking since ${input.hackatimeStartDate})`
        : input.hackatimeProjects.join(", ");
  }
  if (!isBlank(input.hackatimeUid)) {
    fields["Justification - Submitter Hackatime ID"] = input.hackatimeUid;
  }
  if (input.lapseLinks.length > 0) {
    fields["Justification - Lapse Links, comma-separated"] =
      input.lapseLinks.join(", ");
  }
  // Optional in the receiving automation; only sent when we have them.
  if (!isBlank(input.githubUsername)) {
    fields["GitHub Username"] = input.githubUsername;
  }
  const discovery = formatDiscovery(input.discoverySource, input.discoveryDetail);
  if (discovery) {
    fields["How did you hear about this?"] = discovery;
  }
  return { ok: true, fields };
}

async function airtableRequest(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ records: Array<{ id: string }> }> {
  const key = process.env.UNIFIED_AIRTABLE_API_KEY!;
  const base = process.env.UNIFIED_AIRTABLE_BASE_ID!;
  // Airtable rate-limits per token at 5 req/s and answers 429 with a
  // `Retry-After`. Without this, a single 429 loses the push outright and the
  // only recovery is an operator re-running `push:unified` by hand.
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
        // Lets Airtable create an unseen single-select option rather than
        // rejecting the request. `Country` and `State / Province` are free text
        // from HCA, so one unfamiliar value would otherwise fail every field in
        // the payload at once and lose the whole submission.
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
      /* non-JSON error body */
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

export type UnifiedPushResult =
  | { ok: true; recordId: string; updated: boolean }
  | { ok: false; error: string };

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
        // Only the claim winner may release it, else a loser frees the winner's.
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
          thumbnailUrl: true,
          journalEntries: {
            orderBy: { entryDate: "asc" },
            take: 200,
            select: { lapseEvidence: true },
          },
        },
      },
    },
  });
  if (!submission) return fail("Submission not found.");
  if (submission.status !== "ACCEPTED") {
    return fail("Only ACCEPTED finals go to the YSWS Project Submission table.");
  }

  const built = buildUnifiedFields({
    email: submission.user.email,
    firstName: submission.user.firstName,
    lastName: submission.user.lastName,
    birthdate: submission.user.birthdate,
    verificationStatus: submission.user.verificationStatus,
    addressLine1: submission.user.addressLine1,
    addressLine2: submission.user.addressLine2,
    addressCity: submission.user.addressCity,
    addressState: submission.user.addressState,
    addressPostal: submission.user.addressPostal,
    addressCountry: submission.user.addressCountry,
    codeUrl: submission.project?.githubUrl ?? null,
    playableUrl: submission.project?.demoUrl ?? null,
    screenshotUrl: resolvePublicImageUrl(submission.project?.thumbnailUrl ?? null) ?? null,
    description: submission.description ?? submission.project?.description ?? null,
    githubUsername: submission.user.hackatimeGithubUsername,
    discoverySource: submission.user.discoverySource,
    discoveryDetail: submission.user.discoveryDetail,
    hackatimeUid: submission.hackatimeSourceUid,
    hackatimeProjects: submission.hackatimeSourceProjects,
    hackatimeStartDate: submission.hackatimeSourceStartDate,
    lapseLinks: lapseLinksFromJournals(submission.project?.journalEntries ?? []),
  });
  if (!built.ok) return fail(built.error);

  // Claim before touching Airtable: webhook and operator can race, and two POSTs
  // leave one submission with two Unified records. `unifiedClaimedAt` must be a
  // distinct column; claiming by clearing `unifiedError` leaves the
  // `unifiedAirtableRecordId: null` predicate true, so both callers proceed.
  const wonClaim = await prisma.submission.updateMany({
    where: { id: submissionId, unifiedClaimedAt: null },
    data: { unifiedClaimedAt: new Date() },
  });
  if (wonClaim.count !== 1) {
    const settled = await prisma.submission.findUnique({
      where: { id: submissionId },
      select: { unifiedAirtableRecordId: true },
    });
    // The winner finished: adopt its record rather than reporting a failure.
    if (settled?.unifiedAirtableRecordId) {
      return { ok: true, recordId: settled.unifiedAirtableRecordId, updated: false };
    }
    return fail("Another Unified push is already in flight for this submission.");
  }

  try {
    let recordId = submission.unifiedAirtableRecordId;
    let updated = false;
    if (recordId) {
      await airtableRequest("PATCH", OPS_TABLE_ID, {
        records: [{ id: recordId, fields: built.fields }],
      });
      updated = true;
    } else {
      const created = await airtableRequest("POST", OPS_TABLE_ID, {
        records: [{ fields: built.fields }],
      });
      recordId = created.records[0]?.id ?? null;
      if (!recordId) {
        return fail("Airtable did not return a record ID.", { releaseClaim: true });
      }
    }
    await prisma.submission.updateMany({
      where: { id: submission.id },
      data: {
        unifiedAirtableRecordId: recordId,
        unifiedError: null,
        unifiedSentAt: new Date(),
        unifiedClaimedAt: null,
      },
    });
    return { ok: true, recordId, updated };
  } catch (e) {
    // Release the claim so the operator can retry; leaving it set would wedge
    // the submission permanently.
    return fail(
      e instanceof Error ? e.message.slice(0, 500) : "Unified push failed.",
      { releaseClaim: true },
    );
  }
}
