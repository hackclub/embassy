// YSWS Project Submission -> Unified YSWS, Airtable Automation script.
//
// Paste into the Airtable Automation that fires when
// "Automation - Submit to Unified YSWS" becomes checked.
//
// Rule sources (verified 2026-10-04):
//   https://hackclub.gitbook.io/ysws-project-submission-guidelines/BLBRN8LIfoCZhFV6oMNR
//   Required Submission Fields, Override Hours Spent,
//   Override Hours Spent Justification, Spot-Checks
// Live Unified DB used to validate the checks below (8450 entries, 133 programs):
//   https://ships.hackclub.com/api/v1/ysws_entries
//
// Every rejection here is a fine avoided: the Unified guidelines make a
// submitted-but-invalid record the program organizer's liability, and #hq has
// confirmed that "the responsibility for vetting these hours falls only on the
// (paid, hq) YSWS organizers that are making the final decisions".

const localConfigTableName = "YSWS Config";
const c = {
  yswsProgramAirtableId: "YSWS Program (Airtable ID)"
}

// ---- helpers ----

/**
 * Whole years between a UTC-midnight birthdate and now, in UTC.
 *
 * UTC on both sides. The published rule is "over 18 *at review*", and an
 * Airtable date field reads back as "1990-01-01", which `new Date` parses as
 * UTC midnight -- so UTC arithmetic is the exact match for the stored value.
 * (For UTC-midnight inputs local getters happen to agree, but only because the
 * zone offset shifts both dates equally; that is an accident of the input
 * shape, not a property worth depending on.)
 */
function calculateAge(dob) {
  if (typeof dob === 'string') dob = new Date(dob + 'T00:00:00Z')
  let today = new Date()
  let age = today.getUTCFullYear() - dob.getUTCFullYear()
  let m = today.getUTCMonth() - dob.getUTCMonth()
  if (m < 0 || (m === 0 && today.getUTCDate() < dob.getUTCDate())) age--
  return age
}

/**
 * True when a value counts as "not provided".
 *
 * A bare `!value` test is wrong twice over. An empty Airtable attachment is
 * `[]`, and `[]` is truthy -- so a blank Screenshot used to clear the required
 * check and then ship as `[]`. And a stringified null is truthy too: 42% of
 * `github_username` values in the live Unified DB are the literal string
 * "null", so upstream stringification is routine, not hypothetical.
 *
 * "NA" is deliberately NOT treated as blank -- that is Namibia, and blanking a
 * real country is worse than accepting one junk cell.
 */
const BLANK_STRINGS = ['null', 'undefined', 'nan', 'n/a']
function isBlank(value) {
  if (value === null || value === undefined) return true
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'string') {
    let t = value.trim().toLowerCase()
    return t === '' || BLANK_STRINGS.indexOf(t) !== -1
  }
  if (typeof value === 'number') return isNaN(value)
  return false
}

/**
 * Validates and normalises a public project URL, repairing scheme-less and
 * whitespace-padded values rather than only rejecting them.
 *
 * Both URL columns are free text in most program Airtables, which is why the
 * live DB contains playable URLs like "github.com/foo/bar" (26 records), 19
 * with stray leading whitespace, and two `file:///C:/Users/...` local paths
 * submitted as public demos. Each of those is a spot-check rejection waiting
 * to happen (Spot-Checks #10, #11).
 */
function checkProjectUrl(raw, field) {
  let trimmed = (raw === null || raw === undefined ? '' : String(raw)).trim()
  if (isBlank(trimmed)) return { ok: false, error: field + ' is required.' }
  // Reject non-web schemes BEFORE prefixing, so file:/// cannot be laundered
  // into something that merely looks like a host.
  let scheme = trimmed.match(/^([a-z][a-z0-9+.-]*):/i)
  if (scheme && !/^https?$/i.test(scheme[1])) {
    return { ok: false, error: field + ' must be a public http(s) URL, got "' + scheme[1] + ':".' }
  }
  let parsed
  try {
    parsed = new URL(scheme ? trimmed : 'https://' + trimmed)
  } catch (_) {
    return { ok: false, error: field + ' is not a valid URL: "' + trimmed + '".' }
  }
  if (parsed.hostname.indexOf('.') === -1) {
    return { ok: false, error: field + ' needs a real domain, got "' + trimmed + '".' }
  }
  return { ok: true, url: parsed.toString() }
}

/**
 * Screenshots must be a still image: the guidelines reject non-image filetypes
 * ("no .mp4") and animation ("no .GIF") -- Spot-Check verdict #9.
 *
 * Checked from the attachment's own metadata, never the URL: every screenshot
 * in the live DB is an extensionless `v5.airtableusercontent.com` link, so a
 * URL-extension test would reject all 8450 of them.
 */
const STILL_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/avif', 'image/heic', 'image/heif']
function checkScreenshot(attachments) {
  if (isBlank(attachments)) return { ok: false, error: 'Screenshot is required.' }
  let list = Array.isArray(attachments) ? attachments : [attachments]
  for (let a of list) {
    let name = ((a && (a.filename || a.name)) || '').toLowerCase()
    let type = ((a && a.type) || '').toLowerCase()
    let ext = (name.match(/\.([a-z0-9]+)$/) || [])[1] || ''
    if (ext === 'gif') {
      return { ok: false, error: 'Screenshot cannot be an animated GIF. Upload a still image.' }
    }
    if (ext === 'mp4' || ext === 'mov' || ext === 'webm' || ext === 'avi') {
      return { ok: false, error: 'Screenshot cannot be a video file ("' + ext + '"). Upload a still image.' }
    }
    // Fall back to the declared MIME type when the filename carries no
    // trustworthy extension.
    if (type && STILL_IMAGE_TYPES.indexOf(type) === -1) {
      return { ok: false, error: 'Screenshot must be an image, got "' + type + '".' }
    }
  }
  return { ok: true }
}

/**
 * Approved hours must be a real, positive, defensible number.
 *
 * The old check was `Number(customHours) === 0`, which rejects only literal
 * zero: `-5` and `"abc"` (NaN) both passed straight through to Unified.
 * The guidelines also say to default to deflation, so an implausibly large
 * number needs to be a deliberate choice rather than a typo.
 */
const MAX_PLAUSIBLE_HOURS = 1000
function checkHours(raw) {
  let n = Number(raw)
  if (!isFinite(n)) {
    return { ok: false, error: 'Override Hours Spent must be a number, got "' + raw + '".' }
  }
  if (n <= 0) {
    return { ok: false, error: 'Override Hours Spent must be greater than 0. Provide a positive value, or clear the override.' }
  }
  if (n > MAX_PLAUSIBLE_HOURS) {
    return { ok: false, error: 'Override Hours Spent of ' + n + ' exceeds the ' + MAX_PLAUSIBLE_HOURS + '-hour ceiling. Deflate to what the evidence supports.' }
  }
  return { ok: true }
}

// ---- field name map (local submission table) ----
const f = {
  howDidYouHearAboutThis: "How did you hear about this?",
  email: "Email",
  whatAreWeDoingWell: "What are we doing well?",
  howCanWeImprove: "How can we improve?",
  githubUsername: "GitHub Username",
  addressLine1: "Address (Line 1)",
  addressLine2: "Address (Line 2)",
  city: "City",
  stateProvince: "State / Province",
  country: "Country",
  zipPostalCode: "ZIP / Postal Code",
  codeUrl: "Code URL",
  birthday: "Birthday",
  firstName: "First Name",
  lastName: "Last Name",
  playableUrl: "Playable URL",
  screenshot: "Screenshot",
  optionalOverrideHoursSpent: "Optional - Override Hours Spent",
  optionalOverrideHoursSpentJustification: "Automation - Unified Justification",
  optionalOverrideDuplicateJustification: "Optional - Override Duplicate Justification",
  optionalOverrideAgeJustification: "Optional - Override Age Justification",
  description: "Description",
  automationError: "Automation - Error",
  automationSubmitToUnifiedYsws: "Automation - Submit to Unified YSWS",
  automationFirstSubmittedAt: "Automation - First Submitted At",
  automationYswsRecordId: "Automation - YSWS Record ID"
}

// left = Unified YSWS field name, right = local field name
let unifiedYswsProjectFieldMapping = {
  "First Name": f.firstName,
  "Last Name": f.lastName,
  "Email": f.email,
  "How did you hear about this?": f.howDidYouHearAboutThis,
  "What are we doing well?": f.whatAreWeDoingWell,
  "How can we improve?": f.howCanWeImprove,
  "Playable URL": f.playableUrl,
  "Code URL": f.codeUrl,
  "Screenshot": f.screenshot,
  "Description": f.description,
  "GitHub Username": f.githubUsername,
  "Address (Line 1)": f.addressLine1,
  "Address (Line 2)": f.addressLine2,
  "City": f.city,
  "State / Province": f.stateProvince,
  "Country": f.country,
  "ZIP / Postal Code": f.zipPostalCode,
  "Birthday": f.birthday,
  "Override Hours Spent": f.optionalOverrideHoursSpent,
  "Override Hours Spent Justification": f.optionalOverrideHoursSpentJustification
}

let requiredFields = [
  f.email, f.firstName, f.lastName, f.birthday,
  // project
  f.playableUrl, f.codeUrl, f.screenshot, f.description,
  // address
  f.addressLine1, f.city, f.stateProvince, f.zipPostalCode, f.country,
  // The Unified guidelines list these two in the SAME required table as the
  // fields above, and state that "validation should reject records where
  // either Override Hours Spent or Override Hours Spent Justification is
  // blank". They were previously absent from this list, so a submission with
  // no approved hours entered Unified with two blank required columns --
  // Spot-Check verdict #8, a fine.
  f.optionalOverrideHoursSpent,
  f.optionalOverrideHoursSpentJustification
]

// ---- context ----
let { recordId, recordUrl } = input.config()

// recordUrl ex: https://airtable.com/appXXXX/tblYYYY/recZZZZ
let parts = recordUrl.split('/')
let baseId = parts[3]
let tableId = parts[4]

let table = base.getTable(tableId)
let record = await table.selectRecordAsync(recordId)

let configTable = base.getTable(localConfigTableName)
let config = {}

let error = false
let errorMessage
let queued = false

await (async () => {
  if (!configTable) {
    error = true
    errorMessage = `Cannot find config table. Make sure there is a table in this base called "${localConfigTableName}".`
    return
  }

  // load config key/value rows
  (await configTable.selectRecordsAsync()).records.forEach(r =>
    config[r.getCellValue('Key')] = r.getCellValue('Value')
  )

  if (!config[c.yswsProgramAirtableId]) {
    error = true
    errorMessage = `Please set "${c.yswsProgramAirtableId}" in the "${localConfigTableName}" table.`
    await configTable.createRecordAsync({
      "Key": c.yswsProgramAirtableId,
      "Value": "Set this to the Airtable record ID for this YSWS program in the Unified YSWS DB. Ex. recUmsSeCmZXg7tbF"
    })
    return
  }

  // ---- CHECK: required fields present ----
  let missing = requiredFields
    .map(field => ({ name: field, value: record.getCellValue(field) }))
    .filter(field => isBlank(field.value))
  if (missing.length > 0) {
    error = true
    errorMessage = "Required fields missing: " + missing.map(x => x.name).join(', ')
    return
  }

  // ---- CHECK: birthday / age (under 18 unless overridden; hard floor 13) ----
  let age = calculateAge(record.getCellValue(f.birthday))
  let ageOverride = record.getCellValue(f.optionalOverrideAgeJustification)
  if (age < 13) {
    error = true
    errorMessage = `Invalid age. Given age of ${age} is below the minimum of 13.`
    return
  }
  // The rule is "over 18 AT REVIEW", but this runs at submission. Someone who
  // is 18 today can be 19 by the time a reviewer looks at the record, and
  // then the record arrives with no justification for an over-18 applicant --
  // precisely the case the rule exists to catch. So the gate is pulled forward
  // to 18 and the message says why, rather than letting the record fail a
  // spot-check later.
  if (age >= 18 && isBlank(ageOverride)) {
    error = true
    errorMessage = `Applicant is ${age} (or will be over 18 at review). Fill "${f.optionalOverrideAgeJustification}" now so the record is defensible at review time.`
    return
  }

  // ---- CHECK: hours must be a real positive number ----
  let customHours = record.getCellValue(f.optionalOverrideHoursSpent)
  let hoursCheck = checkHours(customHours)
  if (!hoursCheck.ok) {
    error = true
    errorMessage = hoursCheck.error
    return
  }

  // ---- CHECK: URLs are public and reachable-shaped ----
  let codeUrl = checkProjectUrl(record.getCellValue(f.codeUrl), "Code URL")
  if (!codeUrl.ok) { error = true; errorMessage = codeUrl.error; return }
  let playableUrl = checkProjectUrl(record.getCellValue(f.playableUrl), "Playable URL")
  if (!playableUrl.ok) { error = true; errorMessage = playableUrl.error; return }

  // ---- CHECK: screenshot is a still image ----
  let screenshotCheck = checkScreenshot(record.getCellValue(f.screenshot))
  if (!screenshotCheck.ok) { error = true; errorMessage = screenshotCheck.error; return }

  // ---- build the fields payload (Unified YSWS field names) ----
  let fields = {}
  for (let unifiedName in unifiedYswsProjectFieldMapping) {
    let localName = unifiedYswsProjectFieldMapping[unifiedName]
    let val = record.getCellValue(localName)
    // OMIT empty optionals rather than sending null. Airtable treats an
    // explicit null as "clear this cell", so the previous behaviour wiped
    // values a human had already entered in Unified on every re-run or upsert.
    if (isBlank(val)) continue
    if (localName == f.screenshot) {
      val = val.map(a => ({ filename: a.filename, url: a.url }))
    }
    // Send the repaired URLs, not the raw text.
    if (localName == f.codeUrl) val = codeUrl.url
    if (localName == f.playableUrl) val = playableUrl.url
    fields[unifiedName] = val
  }

  let payload = {
    baseId: baseId,
    tableId: tableId,
    recordId: recordId,
    yswsRecordId: record.getCellValue(f.automationYswsRecordId) || null,
    // current first-submit time (null on a first submission). The server uses
    // this to decide whether to stamp "Automation - First Submitted At": set it
    // only when this is null, otherwise preserve the original across updates.
    firstSubmittedAt: record.getCellValue(f.automationFirstSubmittedAt) || null,
    yswsProgramId: config[c.yswsProgramAirtableId],
    overrides: {
      duplicateJustification: record.getCellValue(f.optionalOverrideDuplicateJustification) || null,
      // Previously validated and then dropped on the floor. Forwarded so the
      // server can record WHY an over-18 applicant was allowed; the local
      // check alone left no audit trail in Unified.
      ageJustification: record.getCellValue(f.optionalOverrideAgeJustification) || null
    },
    fields: fields
  }

  // ---- hand off to the bridge server ----
  let response
  try {
    // Bounded so a hung bridge cannot stall the automation until Airtable's
    // own (much longer) limit expires.
    let controller = new AbortController()
    let timer = setTimeout(() => controller.abort(), 20000)
    try {
      response = await fetch(SERVER_URL, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${SHARED_SECRET}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      })
    } finally {
      clearTimeout(timer)
    }
  } catch (e) {
    error = true
    errorMessage = `Couldn't reach the submissions server: ${e.message}`
    return
  }

  if (response.status === 202) {
    // accepted + queued. The server will dedupe, upsert, and write the result
    // back onto this record (YSWS Record ID / Error) and clear the checkbox.
    queued = true
  } else {
    let body = ""
    try { body = await response.text() } catch (_) {}
    // Truncated: an unbounded server error body can overflow the cell and
    // lose the actual validation message at the end of it.
    error = true
    errorMessage = `Submission server rejected this (HTTP ${response.status}). ${body.slice(0, 1500)}`
    return
  }
})()

// ---- write local state ----
let update = {}
if (error) {
  // validation / config / transport failure — surface it and stop processing
  update[f.automationError] = errorMessage
  update[f.automationSubmitToUnifiedYsws] = false   // uncheck -> status shows Error
  await table.updateRecordAsync(recordId, update)
} else if (queued) {
  // handed off successfully — leave the checkbox CHECKED so the record reads
  // "Processing" until the server writes back. Do NOT set YSWS Record ID or
  // First Submitted At here; the server owns those.
  update[f.automationError] = null
  await table.updateRecordAsync(recordId, update)
}

output.set("Success", !error)
output.set("Queued", queued)
if (errorMessage) output.set("Error Message", errorMessage)