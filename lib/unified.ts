// Server-only: writes ACCEPTED finals to the YSWS Project Submission table. A
// human-run automation forwards them; Embassy never sets the Submit checkbox or
// the bridge-owned columns.

import { prisma } from "@/lib/prisma";
// From lib/lapse-links, not lib/ari: ari dynamically imports this module.
import { lapseLinksFromJournals } from "@/lib/lapse-links";
import { imagePublicBase, resolvePublicImageUrl } from "@/lib/r2-public-url";
import { fetchWithTimeout } from "@/lib/http";
import { decryptPIIFields, USER_PII_FIELDS } from "@/lib/encryption";
// Read for the prefix list, never re-declared: a second copy of these names is
// a second definition of "our uploads" that can drift from the uploader's.
import { isUploadPrefix, UPLOAD_PREFIXES } from "@/lib/upload-prefixes";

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
  if (parsed.username || parsed.password) {
    // `https://user:pass@github.com/x/y` is a valid URL and reads as a normal
    // host to any spot-checker, but it forwards the maker's credentials verbatim
    // into a shared DB with 133 programs in it. Nothing legitimate puts a
    // userinfo section on a public demo link.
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
    // "Playable URL is broken or cannot be publicly experienced" is a published
    // Unified rejection, and a reviewer on the public internet cannot open
    // 192.168.x.x. This checks literals only — no DNS, no fetch. A reachability
    // probe would match the requirement better but puts a network round trip on
    // the money path, where a flaky host would refuse a submission that is
    // perfectly good. That is logged in OPEN_QUESTIONS.md rather than shipped.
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

/**
 * True when a hostname literal is routable on the public internet.
 *
 * Deliberately literal-only: no DNS resolution. That is what keeps this a pure
 * function with no I/O on the push path, and it still catches the addresses a
 * maker actually types by reflex when testing on their own network.
 *
 * Not a security control — DNS rebinding defeats any such list, and nothing
 * server-side fetches these URLs (see the SSRF sweep: the only server-side
 * consumer of Code URL is GitHub-anchored). This exists because a record naming a
 * private address is a spot-check rejection waiting to happen.
 */
export function isPubliclyRoutableHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost")) return false;
  if (h === "::1" || h === "::" || h === "0.0.0.0") return false;
  // Unique-local (fc00::/7) and link-local (fe80::/10).
  if (/^f[cd][0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h)) return false;
  // Carrier-grade NAT (100.64/10) — common on Tailscale and some ISPs.
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return false;

  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 10 || a === 127 || a === 0) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 169 && b === 254) return false; // link-local, incl. cloud metadata
    if (a === 192 && b === 0) return false; // 192.0.0.0/24 IETF protocol assignments
    if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
    if (a >= 224) return false; // multicast + reserved
    return true;
  }
  // Anything with a dot that is not an IP literal above is a real domain.
  return h.includes(".");
}

/**
 * Extensions the receiving automation accepts for a screenshot
 * (`airtable/ysws-submit-to-unified.js:107`), and the ones it refuses by name.
 *
 * The downstream `checkScreenshot` decides the file type from the attachment's
 * OWN filename extension, so the filename we send is the check itself. It used
 * to be the literal string "screenshot.png", which laundered anything at all: a
 * `.gif` or `.mp4` (Spot-Check verdict #9) arrived labelled "png" with an empty
 * `type` and passed.
 */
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

const UPLOAD_HINT = `Upload it from the project's image picker (${UPLOAD_PREFIXES.join(", ")}).`;

/**
 * Screenshots must be a still image this program actually uploaded, and the
 * filename is taken from the object key rather than invented.
 *
 * Two separate defects, both fail-closed:
 *
 *  1. The hardcoded "screenshot.png" was a lie -- every stored upload is
 *     re-encoded to `.webp` (lib/image-upload.ts normalizeImage), so the
 *     attachment told Unified it was a PNG while the bytes were webp.
 *  2. `ProjectForm` collects the thumbnail URL as free text and
 *     `app/actions/me.ts` accepts any http(s) URL with no upload-prefix check, so
 *     "sharp always re-encodes to webp" protects nothing here: a client can POST
 *     an arbitrary URL, and a `.gif` or `.mp4` at a third-party host would sail
 *     through a downstream check that only reads the filename extension.
 *
 * The URL must therefore be an https URL on this deployment's own image host
 * (lib/r2.ts builds stored URLs from exactly `imagePublicBase()`), under a real
 * `UPLOAD_PREFIXES` directory, three segments deep like the writer writes them.
 */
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
    // No known image host means no way to tell our upload from anyone's. Guessing
    // would be the one option that cannot fail closed.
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
      error: `Screenshot must be an Embassy upload (${UPLOAD_PREFIXES.join("/")}/<user>/<file>), got "${trimmed}". ${UPLOAD_HINT}`,
    };
  }
  const filename = decoded[2]!;
  const dot = filename.lastIndexOf(".");
  // No extension means no evidence of a type, and the downstream check has
  // nothing to go on but an empty `type`. Refuse rather than assume PNG.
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
  /**
   * The YSWS program whose entry already claims this project, if any.
   *
   * Recorded at submit time by `findDoubleDip` and deliberately not enforced
   * there: a feed outage or a false positive must never stop a legitimate
   * submission. It belongs at PUSH time instead, where withholding the Unified
   * record costs one retry rather than a maker's submission.
   */
  doubleDipYsws: string | null;
  /** Which URL matched: "code_url" | "demo_url". Never the URL itself. */
  doubleDipMatchedOn: string | null;
  /**
   * HCA's own YSWS eligibility flag, or null when HCA did not send one.
   *
   * Two organisers in `#ask-the-ysws-orgs` (2026-10-04) confirmed both
   * `verification_status` and `ysws_eligible` must be true before a maker can be
   * shipped anything. We have always checked the first and never the second --
   * the field was stored and mirrored to Airtable, so it was visible to an admin
   * and enforced by nothing.
   */
  yswsEligible: boolean | null;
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

/**
 * Is the Code URL readable by someone who is not logged in?
 *
 * Spot-check verdict #11 is "Code URL broken or not publicly accessible" and #12
 * is "not reproducible". Ari is blunter: "private repos return no commits". A
 * private repository therefore produces a Unified record with no evidence behind
 * it, which is the spot-check finding rather than anything the reviewer did.
 *
 * The important design choice is what counts as a refusal. Only a *definitive*
 * negative refuses:
 *
 *   - 404 / 401 / 403 -> not publicly accessible, refuse
 *   - 2xx / 3xx       -> readable, pass
 *   - timeout, DNS failure, TLS error, 429, 5xx -> PASS
 *
 * That asymmetry is deliberate. Failing closed on our own network trouble would
 * refuse a perfectly good submission because GitHub had a bad minute, on the one
 * path where a refusal costs a maker a round trip through Unified's spot-check
 * process. A timeout is not evidence of a private repo, so it is not treated as
 * one. The cost of being wrong in this direction is a record that gets flagged,
 * which a human can fix; the cost of the other direction is a good submission
 * blocked for no reason.
 *
 * GitHub answers 404 to a logged-out request for a private repository, so no
 * authentication is needed or attempted here.
 */
export async function checkCodeUrlPublic(
  raw: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: `Code URL is not a valid URL: "${raw}".` };
  }

  const isGitHub = url.hostname === "github.com" || url.hostname.endsWith(".github.com");
  // A GitHub tree/blob URL answers 200 for a private repo only when signed in;
  // the canonical /owner/repo form is what both Ari and Unified fetch, so
  // normalise to it rather than probing an arbitrary path.
  const target = isGitHub ? `https://api.github.com/repos${githubRepoPath(url)}` : raw;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(target, {
      method: isGitHub ? "GET" : "HEAD",
      redirect: "follow",
      signal: controller.signal,
      headers: isGitHub
        ? { accept: "application/vnd.github+json", "user-agent": "ysws-unified-preflight" }
        : { "user-agent": "ysws-unified-preflight" },
    });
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
    // Everything else -- 2xx, 3xx after redirects, 429, 5xx -- passes. See the
    // comment above: only a definitive negative is evidence.
    return { ok: true };
  } catch {
    return { ok: true };
  } finally {
    clearTimeout(timer);
  }
}

/** "/owner/repo" from any github.com URL shape, with a trailing slash removed. */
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
  // The published rule is "over 18 AT REVIEW", and the receiving automation
  // enforces exactly that (airtable/ysws-submit-to-unified.js:287-291). It
  // evaluates the age when the record is submitted, which is why the gate is
  // pulled forward to 18 rather than 19: someone who is 18 today is 19 by the
  // time a reviewer opens the record, and then the record reaches Unified with
  // no age justification at all -- precisely the case the rule exists to catch.
  // (This comment previously said the opposite and forwarded every 19+; a
  // submitted-but-invalid record is the program's liability, not HQ's, so the
  // gap is closed here rather than left to a spot-check.)
  //
  // There is no Embassy column for the override, and there must not be: it is a
  // reviewer's justification, made in the ops base. So the refusal names the
  // exact column to fill in.
  if (age >= 18) {
    return {
      ok: false,
      error:
        `Applicant is ${age}, so the Unified "over 18 at review" override applies. ` +
        `Embassy has no column for it: fill "Optional - Override Age Justification" on this ` +
        `submission's row in the YSWS Project Submission table (the ops Airtable base), then ` +
        `re-run the push. Do not edit the birthdate -- HCA data is final.`,
    };
  }
  const screenshot = checkScreenshotUpload(input.screenshotUrl);
  if (!screenshot.ok) return { ok: false, error: screenshot.error };

  if (input.yswsEligible === false) {
    // Only an explicit `false` refuses. `null` means HCA did not send the flag,
    // which is not the same as "ineligible", and refusing on it would mean an
    // upstream integration change silently stops the whole programme from
    // shipping. Null is surfaced to admins instead (see eligibilityAttention).
    return {
      ok: false,
      error:
        `Hack Club Accounts says this maker is not YSWS-eligible, so they cannot be shipped a ` +
        `reward even if the record is approved. Both verification_status and ysws_eligible must be ` +
        `true. Do not edit the flag here -- correct it in Hack Club Accounts first, then re-run ` +
        `the push.`,
    };
  }

  // Duplicate detection.
  //
  // The Unified guidelines are blunt about this: "each record in the unified
  // database must represent a distinct block of effort", and spot-check verdict
  // #1 -- the harshest one, Rejected rather than Needs Changes -- is a duplicate
  // that is not a team project, an update, or an approved cross-program
  // submission. Submitting the same work with the same hours to two programs and
  // having both approved is explicitly not permitted.
  //
  // The override field is "Optional - Override Duplicate Justification", required
  // when "the project shares a Code URL with another project in the Unified
  // Database". Embassy has no such column and must not invent one: it is a
  // reviewer's judgement made in the ops base. So the refusal names the column.
  if (input.doubleDipYsws) {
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

  // Code URL reachability is checked by `checkCodeUrlPublic`, NOT here.
  //
  // This function is deliberately pure and synchronous: 19 tests call it, and a
  // network round trip inside would make every one of them reach the internet.
  // The probe belongs at the push boundary, where I/O already happens.
  // See pushFinalSubmission.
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
    // The filename is the stored object key, not a stand-in. The receiving
    // automation reads the attachment's own extension to decide whether this is
    // a still image (Spot-Check verdict #9).
    Screenshot: [{ url: input.screenshotUrl, filename: screenshot.filename }],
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
          // Read at push time rather than at submit time on purpose: a
          // submission can be resubmitted days later, and the Unified database
          // may have gained a matching entry in between.
          doubleDipYsws: true,
          doubleDipMatchedOn: true,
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
  // User identity fields are encrypted at rest (auth.ts writes them through
  // encryptIfPlaintext), so this is the only place they become plaintext again.
  //
  // Done before the required-field check on purpose. That check treats an
  // envelope as non-blank, so without this a user whose PII fails to decrypt
  // would sail through the "is the address present?" gate and ship
  // `v1:iv:ct` into Unified's Address field — a worse outcome than a refusal,
  // because it looks like a real address until a human reads it. decryptPII
  // falls back to the stored value for pre-encryption rows, so mixed data still
  // works, and decryptPIIFields nulls a field it cannot read rather than
  // returning the envelope.
  const maker = await decryptPIIFields(submission.user, USER_PII_FIELDS);
  // ACCEPTED alone is not a decision. `setSubmissionStatusAction` lets an admin
  // write ACCEPTED directly, with no Ari decision and no credits awarded, and a
  // row like that emits a record with blank "Override Hours Spent" -- Spot-Check
  // verdict #8, a fine. Settling an award is Ari's job
  // (scripts/settle-approved.ts:30 refuses unless Ari reports reviewed/approved),
  // so the push mirrors that bar exactly: an approval this program did not get
  // from Ari cannot be asserted by a flag.
  if (submission.ariPhase !== "reviewed" || submission.ariDecision !== "approved") {
    return fail(
      `Not an Ari approval (ariPhase="${submission.ariPhase ?? "none"}", ` +
        `ariDecision="${submission.ariDecision ?? "none"}"), so this submission cannot go to the ` +
        `YSWS Project Submission table: a status of ACCEPTED is not a decision. Embassy forwards ` +
        `only what Ari approved. If Ari did approve it, set the status back to SUBMITTED (it ` +
        `refuses to settle an ACCEPTED row) and run: bun run settle:approved ${submissionId} ` +
        `— then re-run the push.`,
    );
  }
  // Approved, but the award never settled. Distinct from the case above: here the
  // reviewer said yes and our own ledger is behind, which is what
  // assertSubmissionCanBeAwarded exists to prevent before an award.
  if (submission.creditsAwarded === null) {
    return fail(
      `Ari approved this submission but no credits were awarded (creditsAwarded is empty), ` +
        `so the award did not settle and it cannot go to Unified. Set the status back to ` +
        `SUBMITTED and settle it: bun run settle:approved ${submissionId} — then re-run the push.`,
    );
  }
  // The evidence triple Unified is asked to re-locate. An award without it is
  // refused by assertSubmissionCanBeAwarded, but a push is not an award, and the
  // push is what reaches Unified — where the published rejection for a missing
  // one is "Required evidence cannot be located using the information you
  // provided". Same condition, same wording as lib/submission-accounting.ts:99.
  if (
    !submission.hackatimeSourceUid ||
    submission.hackatimeSourceProjects.filter(Boolean).length === 0 ||
    !submission.hackatimeSourceStartDate
  ) {
    return fail(
      "This submission needs its original Hackatime source verified before it goes to " +
        "Unified. Set the Hackatime source UID, at least one Hackatime source project and the " +
        "tracking start date on the submission, then re-run the push. " +
        `Record id: ${submissionId}.`,
    );
  }

  const built = buildUnifiedFields({
    email: submission.user.email,
    firstName: maker.firstName,
    lastName: maker.lastName,
    birthdate: submission.user.birthdate,
    verificationStatus: submission.user.verificationStatus,
    addressLine1: maker.addressLine1,
    addressLine2: maker.addressLine2,
    addressCity: maker.addressCity,
    addressState: maker.addressState,
    addressPostal: maker.addressPostal,
    addressCountry: maker.addressCountry,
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
    doubleDipYsws: submission.project?.doubleDipYsws ?? null,
    doubleDipMatchedOn: submission.project?.doubleDipMatchedOn ?? null,
    yswsEligible: submission.user.yswsEligible,
  });
  if (!built.ok) return fail(built.error);

  // The one network call in the push, deliberately last of the cheap checks so a
  // malformed submission never reaches out. See checkCodeUrlPublic for why a
  // timeout passes.
  const codePublic = await checkCodeUrlPublic(
    submission.project?.githubUrl ?? "",
  );
  if (!codePublic.ok) return fail(codePublic.error);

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
    // Re-read the record pointer AFTER winning the claim. `submission` was read
    // before the compare-and-set, so its `unifiedAirtableRecordId` is a snapshot
    // that any earlier push may have since filled in: a pusher whose CAS was
    // blocked behind a completed push used to walk on with the stale `null`,
    // POST a second record, and then overwrite the pointer -- orphaning the
    // first with no trace anywhere. One extra read closes that window entirely.
    const current = await prisma.submission.findUnique({
      where: { id: submissionId },
      select: { unifiedAirtableRecordId: true },
    });
    let recordId = current?.unifiedAirtableRecordId ?? null;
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
        return fail("Airtable did not return a record ID. Nothing was created downstream; re-run the push once Airtable is healthy.", { releaseClaim: true });
      }
      // Airtable has no idempotent create for us: `performUpsert` is PATCH-only
      // and needs a field whose value is unique per submission, and this table
      // has none (Email is not unique, and inventing a merge key would let an
      // upsert overwrite an unrelated record). So instead of pretending the POST
      // is atomic, persist the id we were just handed IMMEDIATELY, before any
      // other work: a crash here leaves a recoverable pointer that the next push
      // PATCHes, instead of a silent orphan in the ops base. Narrowed to these
      // few instructions, and the only thing that makes a duplicate detectable.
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
    // Compare-and-set on the pointer, not on the row: a late unwind must not be
    // able to clear the error, stamp `unifiedSentAt` or release the claim of a
    // push that is now pointing somewhere else.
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
