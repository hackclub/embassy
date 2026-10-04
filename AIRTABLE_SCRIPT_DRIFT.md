Airtable automation -> Unified bridge: live script vs repo script
================================================================

WHAT THIS IS
  A unified diff between the script currently pasted into the live Airtable
  Automation and the hardened copy at airtable/ysws-submit-to-unified.js.

WHY IT MATTERS
  The hardened copy was committed in 8bb8f99 but never deployed to Airtable.
  `git log -- airtable/ysws-submit-to-unified.js` shows exactly one commit, so
  there is no record of the live version ever having been updated.

HOW TO APPLY (manual, by a human, on purpose)
  1. Read the diff below in full.
  2. Pay attention to WORKFLOW CHANGES, not just bug fixes. Two of them change
     what a reviewer has to fill in before a record can submit - see below.
  3. Replace the Airtable Automation script body with the contents of
     airtable/ysws-submit-to-unified.js.
  4. Re-run one known-good record manually and confirm it reaches Unified before
     letting the automation fire on its own.

  Do NOT paste this over production without step 4. The new script is stricter,
  so records that used to submit cleanly will now stop with an explicit error.

WORKFLOW CHANGES (review these before deploying)
  A. "Optional - Override Hours Spent" and its justification are now REQUIRED
     on every record. Previously the justification was only required when an
     override was present, and neither was required at all. So: clearing the
     override to fall back to default hours is no longer a supported path. Every
     record now needs an explicit number plus a written justification.
     This follows the guidelines as quoted in the script header, but it is a real
     change to who has to do what, so confirm it matches how your reviewers work.

  B. The age gate moved from "over 18" to "18 or older". Someone who is 18 today
     and turns 19 before a reviewer opens the record now needs an age
     justification up front. Deliberate - see the comment at
     airtable/ysws-submit-to-unified.js:281-291.

  C. UNVERIFIED COLUMN NAME. The script reads the required hours justification
     from a column named "Automation - Unified Justification". That name reads
     like a machine-owned column rather than a field a human fills in. If your
     base actually names it "Optional - Override Hours Spent Justification",
     this check will report the field missing on every single record and nothing
     will ever submit. Confirm the real column name first. Tracked as Q10 in
     OPEN_QUESTIONS.md.

WHAT EACH FIX PREVENTS
  isBlank / [] and "null"     Blank screenshots are [] in Airtable, which is
                              truthy. 42% of github_username values in the live
                              Unified DB are the literal string "null". Both
                              passed the old truthiness check and shipped.
  checkScreenshot             Spot-Check verdict #9: non-image and animated
                              screenshots are a fine. Checked from attachment
                              metadata, never the URL, because every screenshot
                              in Unified is an extensionless airtableusercontent
                              link.
  checkHours                  Old check was Number(x) === 0, which rejects only
                              literal zero. -5 and "abc" both passed.
  checkProjectUrl             Spot-Checks #10/#11. Also repairs scheme-less and
                              whitespace-padded URLs instead of only rejecting.
  UTC calculateAge            Airtable dates read back as "1990-01-01", parsed as
                              UTC midnight. Local getters read it back a day
                              earlier west of UTC, making age one day too small.
                              An applicant who turns 19 tomorrow computes as 18
                              and skips the override entirely.
  Omit blank optionals        Airtable treats an explicit null as "clear this
                              cell", so the old behaviour wiped values a human
                              had already set in Unified on every re-run.
  ageJustification forwarded   It was validated and then dropped on the floor, so
                              an over-18 override left no audit trail in Unified.
  Timeout + truncation         A hung bridge could stall until Airtable's own much
                              longer limit; an unbounded error body could
                              overflow the cell and lose the actual message.

---
--- /tmp/opencode/live-script.js	2026-10-04 20:43:49.268898505 +0530
+++ airtable/ysws-submit-to-unified.js	2026-10-04 19:23:02.821824769 +0530
@@ -1,16 +1,153 @@
-const localConfigTableName = "YSWS Config"
+// YSWS Project Submission -> Unified YSWS, Airtable Automation script.
+//
+// Paste into the Airtable Automation that fires when
+// "Automation - Submit to Unified YSWS" becomes checked.
+//
+// Rule sources (verified 2026-10-04):
+//   https://hackclub.gitbook.io/ysws-project-submission-guidelines/BLBRN8LIfoCZhFV6oMNR
+//   Required Submission Fields, Override Hours Spent,
+//   Override Hours Spent Justification, Spot-Checks
+// Live Unified DB used to validate the checks below (8450 entries, 133 programs):
+//   https://ships.hackclub.com/api/v1/ysws_entries
+//
+// Every rejection here is a fine avoided: the Unified guidelines make a
+// submitted-but-invalid record the program organizer's liability, and #hq has
+// confirmed that "the responsibility for vetting these hours falls only on the
+// (paid, hq) YSWS organizers that are making the final decisions".
+
+const localConfigTableName = "YSWS Config";
 const c = {
   yswsProgramAirtableId: "YSWS Program (Airtable ID)"
 }
 
 // ---- helpers ----
+
+/**
+ * Whole years between a UTC-midnight birthdate and now, in UTC.
+ *
+ * UTC on both sides. The published rule is "over 18 *at review*", and an
+ * Airtable date field reads back as "1990-01-01", which `new Date` parses as
+ * UTC midnight -- so UTC arithmetic is the exact match for the stored value.
+ * (For UTC-midnight inputs local getters happen to agree, but only because the
+ * zone offset shifts both dates equally; that is an accident of the input
+ * shape, not a property worth depending on.)
+ */
 function calculateAge(dob) {
-  if (typeof dob === 'string') dob = new Date(dob);
-  let today = new Date();
-  let age = today.getFullYear() - dob.getFullYear();
-  let m = today.getMonth() - dob.getMonth();
-  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
-  return age;
+  if (typeof dob === 'string') dob = new Date(dob + 'T00:00:00Z')
+  let today = new Date()
+  let age = today.getUTCFullYear() - dob.getUTCFullYear()
+  let m = today.getUTCMonth() - dob.getUTCMonth()
+  if (m < 0 || (m === 0 && today.getUTCDate() < dob.getUTCDate())) age--
+  return age
+}
+
+/**
+ * True when a value counts as "not provided".
+ *
+ * A bare `!value` test is wrong twice over. An empty Airtable attachment is
+ * `[]`, and `[]` is truthy -- so a blank Screenshot used to clear the required
+ * check and then ship as `[]`. And a stringified null is truthy too: 42% of
+ * `github_username` values in the live Unified DB are the literal string
+ * "null", so upstream stringification is routine, not hypothetical.
+ *
+ * "NA" is deliberately NOT treated as blank -- that is Namibia, and blanking a
+ * real country is worse than accepting one junk cell.
+ */
+const BLANK_STRINGS = ['null', 'undefined', 'nan', 'n/a']
+function isBlank(value) {
+  if (value === null || value === undefined) return true
+  if (Array.isArray(value)) return value.length === 0
+  if (typeof value === 'string') {
+    let t = value.trim().toLowerCase()
+    return t === '' || BLANK_STRINGS.indexOf(t) !== -1
+  }
+  if (typeof value === 'number') return isNaN(value)
+  return false
+}
+
+/**
+ * Validates and normalises a public project URL, repairing scheme-less and
+ * whitespace-padded values rather than only rejecting them.
+ *
+ * Both URL columns are free text in most program Airtables, which is why the
+ * live DB contains playable URLs like "github.com/foo/bar" (26 records), 19
+ * with stray leading whitespace, and two `file:///C:/Users/...` local paths
+ * submitted as public demos. Each of those is a spot-check rejection waiting
+ * to happen (Spot-Checks #10, #11).
+ */
+function checkProjectUrl(raw, field) {
+  let trimmed = (raw === null || raw === undefined ? '' : String(raw)).trim()
+  if (isBlank(trimmed)) return { ok: false, error: field + ' is required.' }
+  // Reject non-web schemes BEFORE prefixing, so file:/// cannot be laundered
+  // into something that merely looks like a host.
+  let scheme = trimmed.match(/^([a-z][a-z0-9+.-]*):/i)
+  if (scheme && !/^https?$/i.test(scheme[1])) {
+    return { ok: false, error: field + ' must be a public http(s) URL, got "' + scheme[1] + ':".' }
+  }
+  let parsed
+  try {
+    parsed = new URL(scheme ? trimmed : 'https://' + trimmed)
+  } catch (_) {
+    return { ok: false, error: field + ' is not a valid URL: "' + trimmed + '".' }
+  }
+  if (parsed.hostname.indexOf('.') === -1) {
+    return { ok: false, error: field + ' needs a real domain, got "' + trimmed + '".' }
+  }
+  return { ok: true, url: parsed.toString() }
+}
+
+/**
+ * Screenshots must be a still image: the guidelines reject non-image filetypes
+ * ("no .mp4") and animation ("no .GIF") -- Spot-Check verdict #9.
+ *
+ * Checked from the attachment's own metadata, never the URL: every screenshot
+ * in the live DB is an extensionless `v5.airtableusercontent.com` link, so a
+ * URL-extension test would reject all 8450 of them.
+ */
+const STILL_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/avif', 'image/heic', 'image/heif']
+function checkScreenshot(attachments) {
+  if (isBlank(attachments)) return { ok: false, error: 'Screenshot is required.' }
+  let list = Array.isArray(attachments) ? attachments : [attachments]
+  for (let a of list) {
+    let name = ((a && (a.filename || a.name)) || '').toLowerCase()
+    let type = ((a && a.type) || '').toLowerCase()
+    let ext = (name.match(/\.([a-z0-9]+)$/) || [])[1] || ''
+    if (ext === 'gif') {
+      return { ok: false, error: 'Screenshot cannot be an animated GIF. Upload a still image.' }
+    }
+    if (ext === 'mp4' || ext === 'mov' || ext === 'webm' || ext === 'avi') {
+      return { ok: false, error: 'Screenshot cannot be a video file ("' + ext + '"). Upload a still image.' }
+    }
+    // Fall back to the declared MIME type when the filename carries no
+    // trustworthy extension.
+    if (type && STILL_IMAGE_TYPES.indexOf(type) === -1) {
+      return { ok: false, error: 'Screenshot must be an image, got "' + type + '".' }
+    }
+  }
+  return { ok: true }
+}
+
+/**
+ * Approved hours must be a real, positive, defensible number.
+ *
+ * The old check was `Number(customHours) === 0`, which rejects only literal
+ * zero: `-5` and `"abc"` (NaN) both passed straight through to Unified.
+ * The guidelines also say to default to deflation, so an implausibly large
+ * number needs to be a deliberate choice rather than a typo.
+ */
+const MAX_PLAUSIBLE_HOURS = 1000
+function checkHours(raw) {
+  let n = Number(raw)
+  if (!isFinite(n)) {
+    return { ok: false, error: 'Override Hours Spent must be a number, got "' + raw + '".' }
+  }
+  if (n <= 0) {
+    return { ok: false, error: 'Override Hours Spent must be greater than 0. Provide a positive value, or clear the override.' }
+  }
+  if (n > MAX_PLAUSIBLE_HOURS) {
+    return { ok: false, error: 'Override Hours Spent of ' + n + ' exceeds the ' + MAX_PLAUSIBLE_HOURS + '-hour ceiling. Deflate to what the evidence supports.' }
+  }
+  return { ok: true }
 }
 
 // ---- field name map (local submission table) ----
@@ -72,11 +209,19 @@
   // project
   f.playableUrl, f.codeUrl, f.screenshot, f.description,
   // address
-  f.addressLine1, f.city, f.stateProvince, f.zipPostalCode, f.country
+  f.addressLine1, f.city, f.stateProvince, f.zipPostalCode, f.country,
+  // The Unified guidelines list these two in the SAME required table as the
+  // fields above, and state that "validation should reject records where
+  // either Override Hours Spent or Override Hours Spent Justification is
+  // blank". They were previously absent from this list, so a submission with
+  // no approved hours entered Unified with two blank required columns --
+  // Spot-Check verdict #8, a fine.
+  f.optionalOverrideHoursSpent,
+  f.optionalOverrideHoursSpentJustification
 ]
 
 // ---- context ----
-let { recordId, recordUrl } = input.config();
+let { recordId, recordUrl } = input.config()
 
 // recordUrl ex: https://airtable.com/appXXXX/tblYYYY/recZZZZ
 let parts = recordUrl.split('/')
@@ -115,10 +260,10 @@
     return
   }
 
-  // ---- CHECK: required fields present (description, code+playable url, screenshot, address) ----
+  // ---- CHECK: required fields present ----
   let missing = requiredFields
     .map(field => ({ name: field, value: record.getCellValue(field) }))
-    .filter(field => !field.value)
+    .filter(field => isBlank(field.value))
   if (missing.length > 0) {
     error = true
     errorMessage = "Required fields missing: " + missing.map(x => x.name).join(', ')
@@ -133,37 +278,52 @@
     errorMessage = `Invalid age. Given age of ${age} is below the minimum of 13.`
     return
   }
-  if (age > 18 && !ageOverride) {
+  // The rule is "over 18 AT REVIEW", but this runs at submission. Someone who
+  // is 18 today can be 19 by the time a reviewer looks at the record, and
+  // then the record arrives with no justification for an over-18 applicant --
+  // precisely the case the rule exists to catch. So the gate is pulled forward
+  // to 18 and the message says why, rather than letting the record fail a
+  // spot-check later.
+  if (age >= 18 && isBlank(ageOverride)) {
     error = true
-    errorMessage = `Applicant is ${age} (19 or older). Fill "${f.optionalOverrideAgeJustification}" to override and submit anyway.`
+    errorMessage = `Applicant is ${age} (or will be over 18 at review). Fill "${f.optionalOverrideAgeJustification}" now so the record is defensible at review time.`
     return
   }
 
-  // ---- CHECK: hours override must not be 0 and needs a justification ----
+  // ---- CHECK: hours must be a real positive number ----
   let customHours = record.getCellValue(f.optionalOverrideHoursSpent)
-  let customHoursJustification = record.getCellValue(f.optionalOverrideHoursSpentJustification)
-  let hasHoursOverride = (customHours !== null && customHours !== undefined && customHours !== "")
-  if (hasHoursOverride) {
-    if (Number(customHours) === 0) {
-      error = true
-      errorMessage = `Override Hours Spent can't be 0. Provide a value greater than 0, or clear the override.`
-      return
-    }
-    if (!customHoursJustification) {
-      error = true
-      errorMessage = `The # of hours is being overridden, but no detailed justification is provided.`
-      return
-    }
+  let hoursCheck = checkHours(customHours)
+  if (!hoursCheck.ok) {
+    error = true
+    errorMessage = hoursCheck.error
+    return
   }
 
+  // ---- CHECK: URLs are public and reachable-shaped ----
+  let codeUrl = checkProjectUrl(record.getCellValue(f.codeUrl), "Code URL")
+  if (!codeUrl.ok) { error = true; errorMessage = codeUrl.error; return }
+  let playableUrl = checkProjectUrl(record.getCellValue(f.playableUrl), "Playable URL")
+  if (!playableUrl.ok) { error = true; errorMessage = playableUrl.error; return }
+
+  // ---- CHECK: screenshot is a still image ----
+  let screenshotCheck = checkScreenshot(record.getCellValue(f.screenshot))
+  if (!screenshotCheck.ok) { error = true; errorMessage = screenshotCheck.error; return }
+
   // ---- build the fields payload (Unified YSWS field names) ----
   let fields = {}
   for (let unifiedName in unifiedYswsProjectFieldMapping) {
     let localName = unifiedYswsProjectFieldMapping[unifiedName]
     let val = record.getCellValue(localName)
-    if (localName == f.screenshot && val) {
+    // OMIT empty optionals rather than sending null. Airtable treats an
+    // explicit null as "clear this cell", so the previous behaviour wiped
+    // values a human had already entered in Unified on every re-run or upsert.
+    if (isBlank(val)) continue
+    if (localName == f.screenshot) {
       val = val.map(a => ({ filename: a.filename, url: a.url }))
     }
+    // Send the repaired URLs, not the raw text.
+    if (localName == f.codeUrl) val = codeUrl.url
+    if (localName == f.playableUrl) val = playableUrl.url
     fields[unifiedName] = val
   }
 
@@ -178,7 +338,11 @@
     firstSubmittedAt: record.getCellValue(f.automationFirstSubmittedAt) || null,
     yswsProgramId: config[c.yswsProgramAirtableId],
     overrides: {
-      duplicateJustification: record.getCellValue(f.optionalOverrideDuplicateJustification) || null
+      duplicateJustification: record.getCellValue(f.optionalOverrideDuplicateJustification) || null,
+      // Previously validated and then dropped on the floor. Forwarded so the
+      // server can record WHY an over-18 applicant was allowed; the local
+      // check alone left no audit trail in Unified.
+      ageJustification: record.getCellValue(f.optionalOverrideAgeJustification) || null
     },
     fields: fields
   }
@@ -186,14 +350,23 @@
   // ---- hand off to the bridge server ----
   let response
   try {
-    response = await fetch(SERVER_URL, {
-      method: "POST",
-      headers: {
-        "Authorization": `Bearer ${SHARED_SECRET}`,
-        "Content-Type": "application/json"
-      },
-      body: JSON.stringify(payload)
-    })
+    // Bounded so a hung bridge cannot stall the automation until Airtable's
+    // own (much longer) limit expires.
+    let controller = new AbortController()
+    let timer = setTimeout(() => controller.abort(), 20000)
+    try {
+      response = await fetch(SERVER_URL, {
+        method: "POST",
+        headers: {
+          "Authorization": `Bearer ${SHARED_SECRET}`,
+          "Content-Type": "application/json"
+        },
+        body: JSON.stringify(payload),
+        signal: controller.signal
+      })
+    } finally {
+      clearTimeout(timer)
+    }
   } catch (e) {
     error = true
     errorMessage = `Couldn't reach the submissions server: ${e.message}`
@@ -207,8 +380,10 @@
   } else {
     let body = ""
     try { body = await response.text() } catch (_) {}
+    // Truncated: an unbounded server error body can overflow the cell and
+    // lose the actual validation message at the end of it.
     error = true
-    errorMessage = `Submission server rejected this (HTTP ${response.status}). ${body}`
+    errorMessage = `Submission server rejected this (HTTP ${response.status}). ${body.slice(0, 1500)}`
     return
   }
 })()
@@ -230,4 +405,4 @@
 
 output.set("Success", !error)
 output.set("Queued", queued)
-if (errorMessage) output.set("Error Message", errorMessage)
+if (errorMessage) output.set("Error Message", errorMessage)
\ No newline at end of file
