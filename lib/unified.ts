// Server-only: writes ACCEPTED finals to the YSWS Project Submission table.
// A human-run automation forwards them to Unified; Embassy never sets the
// Submit checkbox or the bridge-owned columns.

import { prisma } from "@/lib/prisma";
import { lapseLinksFromJournals } from "@/lib/ari";
import { resolvePublicImageUrl } from "@/lib/r2-public-url";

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

export function calculateAge(birthdate: Date, now = new Date()): number {
  let age = now.getFullYear() - birthdate.getFullYear();
  const m = now.getMonth() - birthdate.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birthdate.getDate())) age -= 1;
  return age;
}

export interface UnifiedFinalInput {
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  birthdate: Date | null;
  verificationStatus: string | null;
  addressLine1: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressPostal: string | null;
  addressCountry: string | null;
  codeUrl: string | null;
  playableUrl: string | null;
  screenshotUrl: string | null;
  description: string | null;
  hackatimeUid: string | null;
  hackatimeProjects: string[];
  hackatimeStartDate: string | null;
  lapseLinks: string[];
}

export type UnifiedFields = Record<string, unknown>;

export function buildUnifiedFields(
  input: UnifiedFinalInput,
): { ok: true; fields: UnifiedFields } | { ok: false; error: string } {
  const missing: string[] = [];
  if (!input.email) missing.push("Email");
  if (!input.firstName) missing.push("First Name");
  if (!input.lastName) missing.push("Last Name");
  if (!input.birthdate) missing.push("Birthday");
  if (!input.playableUrl) missing.push("Playable URL");
  if (!input.codeUrl) missing.push("Code URL");
  if (!input.screenshotUrl) missing.push("Screenshot");
  if (!input.description) missing.push("Description");
  if (!input.addressLine1) missing.push("Address (Line 1)");
  if (!input.addressCity) missing.push("City");
  if (!input.addressState) missing.push("State / Province");
  if (!input.addressPostal) missing.push("ZIP / Postal Code");
  if (!input.addressCountry) missing.push("Country");
  if (missing.length > 0) {
    return { ok: false, error: `Required fields missing: ${missing.join(", ")}` };
  }
  if (input.verificationStatus !== "verified") {
    return {
      ok: false,
      error:
        "HCA identity is not verified. Complete Hack Club verification and sign in again.",
    };
  }
  const age = calculateAge(input.birthdate!);
  if (age < 13 || age > 18) {
    return {
      ok: false,
      error: `Applicant age ${age} is outside the 13-18 range. HCA data is final; no override exists.`,
    };
  }
  const fields: UnifiedFields = {
    "First Name": input.firstName,
    "Last Name": input.lastName,
    Email: input.email,
    Birthday: input.birthdate!.toISOString().slice(0, 10),
    "Address (Line 1)": input.addressLine1,
    City: input.addressCity,
    "State / Province": input.addressState,
    "ZIP / Postal Code": input.addressPostal,
    Country: input.addressCountry,
    "Code URL": input.codeUrl,
    "Playable URL": input.playableUrl,
    Description: input.description,
    Screenshot: [{ url: input.screenshotUrl, filename: "screenshot.png" }],
  };
  if (input.hackatimeProjects.length > 0) {
    fields["Justification - Hackatime Project Name(s) + Date Range(s)"] =
      input.hackatimeStartDate
        ? `${input.hackatimeProjects.join(", ")} (tracking since ${input.hackatimeStartDate})`
        : input.hackatimeProjects.join(", ");
  }
  if (input.hackatimeUid) {
    fields["Justification - Submitter Hackatime ID"] = input.hackatimeUid;
  }
  if (input.lapseLinks.length > 0) {
    fields["Justification - Lapse Links, comma-separated"] =
      input.lapseLinks.join(", ");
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
  const res = await fetch(
    `https://api.airtable.com/v0/${encodeURIComponent(base)}/${encodeURIComponent(path)}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  if (!res.ok) {
    let detail = "";
    try {
      const data = (await res.json()) as { error?: { message?: string } };
      detail = data?.error?.message ?? "";
    } catch {
      /* non-JSON error body */
    }
    throw new Error(`Airtable ${res.status}: ${detail || res.statusText}`);
  }
  return (await res.json()) as { records: Array<{ id: string }> };
}

export type UnifiedPushResult =
  | { ok: true; recordId: string; updated: boolean }
  | { ok: false; error: string };

export async function pushFinalSubmission(
  submissionId: string,
): Promise<UnifiedPushResult> {
  const fail = async (error: string): Promise<UnifiedPushResult> => {
    await prisma.submission.updateMany({
      where: { id: submissionId },
      data: { unifiedError: error.slice(0, 2000) },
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
    addressCity: submission.user.addressCity,
    addressState: submission.user.addressState,
    addressPostal: submission.user.addressPostal,
    addressCountry: submission.user.addressCountry,
    codeUrl: submission.project?.githubUrl ?? null,
    playableUrl: submission.project?.demoUrl ?? null,
    screenshotUrl: resolvePublicImageUrl(submission.project?.thumbnailUrl ?? null) ?? null,
    description: submission.description ?? submission.project?.description ?? null,
    hackatimeUid: submission.hackatimeSourceUid,
    hackatimeProjects: submission.hackatimeSourceProjects,
    hackatimeStartDate: submission.hackatimeSourceStartDate,
    lapseLinks: lapseLinksFromJournals(submission.project?.journalEntries ?? []),
  });
  if (!built.ok) return fail(built.error);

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
      if (!recordId) return fail("Airtable did not return a record ID.");
    }
    await prisma.submission.updateMany({
      where: { id: submission.id },
      data: {
        unifiedAirtableRecordId: recordId,
        unifiedError: null,
        unifiedSentAt: new Date(),
      },
    });
    return { ok: true, recordId, updated };
  } catch (e) {
    return fail(e instanceof Error ? e.message.slice(0, 500) : "Unified push failed.");
  }
}
