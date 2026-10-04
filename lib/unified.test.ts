import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  buildUnifiedFields,
  calculateAge,
  checkProjectUrl,
  checkCodeUrlPublic,
  checkScreenshotUpload,
  isBlank,
  type UnifiedFinalInput,
} from "./unified";

// Screenshots are refused unless they are this deployment's own uploads, and the
// host is read from the environment (lib/r2.ts builds stored URLs from
// imagePublicBase()). Restored exactly, so this file leaks nothing to the next.
const IMAGE_BASE = "https://img.example.test";
const savedImageBase = process.env.R2_PUBLIC_URL;
beforeEach(() => {
  process.env.R2_PUBLIC_URL = IMAGE_BASE;
});
afterEach(() => {
  if (savedImageBase === undefined) delete process.env.R2_PUBLIC_URL;
  else process.env.R2_PUBLIC_URL = savedImageBase;
});

const base: UnifiedFinalInput = {
  email: "heidi@example.test",
  firstName: "Heidi",
  lastName: "Trashworth",
  birthdate: new Date("2010-06-15T00:00:00Z"),
  verificationStatus: "verified",
  addressLine1: "15 Falls Road",
  addressLine2: null,
  addressCity: "Shelburne",
  addressState: "VT",
  addressPostal: "05482",
  addressCountry: "US",
  codeUrl: "https://github.com/hackclub/demo",
  playableUrl: "https://demo.example.test",
  // The shape storeImageUpload actually writes: <public base>/<prefix>/<user>/<key>.webp
  screenshotUrl: `${IMAGE_BASE}/thumbnails/heidi/0123456789abcdef0123456789abcdef.webp`,
  description: "A demo project.",
  githubUsername: "heidi",
  discoverySource: "slack",
  discoveryDetail: null,
  hackatimeUid: "12345",
  hackatimeProjects: ["demo"],
  hackatimeStartDate: "2026-06-01",
  lapseLinks: ["https://lapse.hackclub.com/timelapse/abc"],
  doubleDipYsws: null,
  doubleDipMatchedOn: null,
  yswsEligible: true,
};

describe("buildUnifiedFields", () => {
  it("maps HCA identity and project into ops-table fields", () => {
    const r = buildUnifiedFields(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["First Name"]).toBe("Heidi");
    expect(r.fields["Email"]).toBe("heidi@example.test");
    expect(r.fields["Birthday"]).toBe("2010-06-15");
    expect(r.fields["Code URL"]).toBe("https://github.com/hackclub/demo");
    expect(r.fields["Justification - Submitter Hackatime ID"]).toBe("12345");
    expect(
      r.fields["Justification - Hackatime Project Name(s) + Date Range(s)"],
    ).toContain("demo");
    expect(
      r.fields["Justification - Lapse Links, comma-separated"],
    ).toContain("lapse.hackclub.com");
    expect(r.fields["Automation - Submit to Unified YSWS"]).toBeUndefined();
  });

  it("fails closed on missing required fields without naming a record", () => {
    const r = buildUnifiedFields({ ...base, email: null, addressCity: null });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("Email");
    expect(r.error).toContain("City");
  });

  it("blocks unverified identity", () => {
    const r = buildUnifiedFields({ ...base, verificationStatus: "pending" });
    expect(r.ok).toBe(false);
  });

  it("blocks under-13 with no override path", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2020-01-01T00:00:00Z"),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("no override");
  });

  it("blocks 18+ until the age override exists, at 18 and not 19", () => {
    // WHAT CHANGED: this test used to be
    //   "forwards over-18 so the receiving automation can apply its override",
    // asserting `r.ok === true` for a 2000-01-01 birthdate, with the reasoning
    // that "a hard block here would strand an approved submission". That
    // reasoning was wrong in both directions. The published rule is "over 18 AT
    // REVIEW" (R3), and the receiving automation evaluates it at submission
    // (airtable/ysws-submit-to-unified.js:287-291): someone who is 18 today is
    // 19 by the time a reviewer opens the record, so the record arrives with no
    // age justification -- the exact case the rule exists to catch. Worse, the
    // automation refuses the record and leaves it in the ops base with the
    // Submit checkbox unticked: stranded in the same place, minus the push. And
    // a submitted-but-invalid record is the PROGRAM's liability (R1), not HQ's,
    // so the gap cannot be left to a spot-checker.
    //
    // The gate is therefore at 18, and the refusal names the column the operator
    // has to fill in, because Embassy deliberately has no such column.
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2000-01-01T00:00:00Z"),
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("Optional - Override Age Justification");
    expect(r.error).toContain("YSWS Project Submission");
  });

  it("still forwards an under-18 applicant, whose record needs no override", () => {
    const r = buildUnifiedFields({
      ...base,
      birthdate: new Date("2010-06-15T00:00:00Z"),
    });
    expect(r.ok).toBe(true);
  });

  it("sends the GitHub handle and discovery answer", () => {
    const r = buildUnifiedFields(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["GitHub Username"]).toBe("heidi");
    expect(r.fields["How did you hear about this?"]).toBe("Hack Club Slack");
  });

  it("appends the free-text detail when the answer is 'other'", () => {
    const r = buildUnifiedFields({
      ...base,
      discoverySource: "other",
      discoveryDetail: "a Hack Club workshop",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["How did you hear about this?"]).toBe(
      "Other: a Hack Club workshop",
    );
  });

  it("sends Address (Line 2) only when present", () => {
    const without = buildUnifiedFields({ ...base, addressLine2: null });
    expect(without.ok).toBe(true);
    if (without.ok) {
      // Omitted, not null: an explicit null would clear a cell that a human
      // may have filled in on the receiving side.
      expect(without.fields["Address (Line 2)"]).toBeUndefined();
    }
    const withLine2 = buildUnifiedFields({ ...base, addressLine2: "Flat 2" });
    expect(withLine2.ok).toBe(true);
    if (withLine2.ok) {
      expect(withLine2.fields["Address (Line 2)"]).toBe("Flat 2");
    }
  });

  it("omits the discovery column entirely when unanswered", () => {
    const r = buildUnifiedFields({
      ...base,
      discoverySource: null,
      discoveryDetail: null,
      githubUsername: null,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fields["How did you hear about this?"]).toBeUndefined();
    expect(r.fields["GitHub Username"]).toBeUndefined();
  });

  it("never sends phone or other unmapped claims", () => {
    const r = buildUnifiedFields(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const dump = JSON.stringify(r.fields);
    expect(dump).not.toContain("phone");
    expect(dump).not.toContain("slack");
  });
});

describe("calculateAge", () => {
  it("is stable across host timezones", () => {
    // Local-time getters made this 18 for any host west of UTC, which silently
    // skipped the age-override requirement for a submitter turning 19 that day.
    expect(calculateAge(new Date("2007-06-15T00:00:00Z"), new Date("2026-06-15T00:00:00Z"))).toBe(19);
    expect(calculateAge(new Date("2010-06-15T00:00:00Z"), new Date("2026-06-14T00:00:00Z"))).toBe(15);
    expect(calculateAge(new Date("2010-06-15T00:00:00Z"), new Date("2026-06-15T00:00:00Z"))).toBe(16);
  });

  it("does not age someone up a day early", () => {
    const dob = new Date("2013-05-10T00:00:00Z");
    expect(calculateAge(dob, new Date("2026-05-09T23:59:59Z"))).toBe(12);
    expect(calculateAge(dob, new Date("2026-05-10T00:00:00Z"))).toBe(13);
  });
});

describe("isBlank", () => {
  it("treats a stringified null as missing", () => {
    // 42% of `github_username` values in the live Unified DB are "null".
    expect(isBlank("null")).toBe(true);
    expect(isBlank("NULL")).toBe(true);
    expect(isBlank("  null  ")).toBe(true);
    expect(isBlank(undefined)).toBe(true);
    expect(isBlank("")).toBe(true);
  });

  it("treats an empty attachment array as missing", () => {
    // `[]` is truthy, so a bare `!value` required-field check passes it.
    expect(isBlank([])).toBe(true);
    expect(isBlank([{ url: "x" }])).toBe(false);
  });

  it("does not swallow legitimate values", () => {
    expect(isBlank("NA")).toBe(false); // Namibia
    expect(isBlank("0")).toBe(false);
    expect(isBlank(0)).toBe(false);
  });
});

describe("checkScreenshotUpload", () => {
  it("names the attachment after the stored object, not 'screenshot.png'", () => {
    // The downstream checkScreenshot decides the file type from the attachment's
    // OWN filename, and every upload is re-encoded to .webp, so a hardcoded
    // "png" was a lie that also laundered non-images (Spot-Check verdict #9).
    const r = checkScreenshotUpload(
      `${IMAGE_BASE}/thumbnails/heidi/0123456789abcdef0123456789abcdef.webp`,
    );
    expect(r.ok && r.filename).toBe("0123456789abcdef0123456789abcdef.webp");
  });

  it("refuses an animation or a video even on our own host", () => {
    for (const file of ["clip.gif", "timelapse.mp4", "reel.webm", "shot.mov"]) {
      const r = checkScreenshotUpload(`${IMAGE_BASE}/thumbnails/heidi/${file}`);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("still image");
    }
  });

  it("refuses a URL pasted into the form from anywhere else", () => {
    // app/actions/me.ts takes any http(s) URL as thumbnailUrl, and sharp only
    // re-encodes uploads that went through /api/uploads -- so this is the
    // cheapest way a .gif or an HTML page reaches a record.
    const r = checkScreenshotUpload("https://cdn.example.test/any/whatever.gif");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("this program uploaded");
  });

  it("refuses our host but outside an upload prefix", () => {
    // `UPLOAD_PREFIXES` is read from lib/upload-prefixes.ts, never re-listed here.
    const r = checkScreenshotUpload(`${IMAGE_BASE}/secrets/heidi/0123456789abcdef0123456789abcdef.webp`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("thumbnails");
  });

  it("refuses an extensionless key rather than guessing", () => {
    const r = checkScreenshotUpload(`${IMAGE_BASE}/thumbnails/heidi/0123456789abcdef0123456789abcdef`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("no file extension");
  });

  it("refuses plain http and a missing image host", () => {
    expect(checkScreenshotUpload("http://img.example.test/thumbnails/h/a.webp").ok).toBe(false);
    delete process.env.R2_PUBLIC_URL;
    const savedAuthUrl = process.env.AUTH_URL;
    delete process.env.AUTH_URL;
    const r = checkScreenshotUpload(`${IMAGE_BASE}/thumbnails/heidi/a.webp`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("no image host configured");
    if (savedAuthUrl !== undefined) process.env.AUTH_URL = savedAuthUrl;
  });

  it("requires a value, and treats a stringified null as no value", () => {
    expect(checkScreenshotUpload(null).ok).toBe(false);
    expect(checkScreenshotUpload("null").ok).toBe(false);
  });
});

describe("checkProjectUrl", () => {
  it("normalises a scheme-less URL", () => {
    const r = checkProjectUrl("github.com/hackclub/demo", "Code URL");
    expect(r.ok && r.url).toBe("https://github.com/hackclub/demo");
  });

  it("trims stray whitespace", () => {
    const r = checkProjectUrl("  https://demo.example.test/  ", "Playable URL");
    expect(r.ok && r.url).toBe("https://demo.example.test/");
  });

  it("refuses a local file path submitted as a public demo", () => {
    const r = checkProjectUrl("file:///C:/Users/x/index.html", "Playable URL");
    expect(r.ok).toBe(false);
  });

  it("refuses junk that survives a scheme prefix", () => {
    expect(checkProjectUrl("null", "Code URL").ok).toBe(false);
    expect(checkProjectUrl("localhost", "Code URL").ok).toBe(false);
  });

  it("refuses embedded credentials instead of forwarding them to Unified", () => {
    // `parsed.hostname` is "github.com" here, so the old shape check passed and
    // the maker's password would have been written verbatim into a DB shared by
    // 133 programs.
    for (const raw of [
      "https://user:pass@github.com/x/y",
      "https://token@github.com/x/y",
    ]) {
      const r = checkProjectUrl(raw, "Code URL");
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("credentials");
    }
  });
});

  // Spot-check verdict #1 is Rejected -- not "Needs Changes" -- for a duplicate
  // that isn't a team project, an update, or an approved cross-program
  // submission. This is the one gate that prevents the harshest verdict.
  describe("duplicate detection", () => {
    it("refuses when the code URL already appears via another YSWS program", () => {
      const r = buildUnifiedFields({
        ...base,
        doubleDipYsws: "Macondo",
        doubleDipMatchedOn: "code_url",
      });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error).toContain("Macondo");
        // The refusal must name the exact field a human has to fill.
        expect(r.error).toContain("Optional - Override Duplicate Justification");
      }
    });

    it("names the demo URL when that is what matched", () => {
      const r = buildUnifiedFields({
        ...base,
        doubleDipYsws: "Rift",
        doubleDipMatchedOn: "demo_url",
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("demo URL");
    });

    it("passes when nothing matched", () => {
      expect(buildUnifiedFields(base).ok).toBe(true);
    });

    // A malformed submission must be rejected on its own merits before the
    // duplicate notice, so the maker is not told to go fill an Airtable column
    // for a record that cannot be pushed anyway.
    it("reports missing fields ahead of a duplicate", () => {
      const r = buildUnifiedFields({
        ...base,
        email: null,
        doubleDipYsws: "Macondo",
        doubleDipMatchedOn: "code_url",
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("Required fields missing");
    });
  });

  // Two organisers in #ask-the-ysws-orgs confirmed both flags must be true before a
  // maker can be shipped anything. We enforced one and never the other.
  describe("YSWS eligibility", () => {
    it("refuses when HCA says the maker is not eligible", () => {
      const r = buildUnifiedFields({ ...base, yswsEligible: false });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error).toContain("not YSWS-eligible");
        // The flag belongs to Hack Club Accounts, not to us.
        expect(r.error).toContain("Hack Club Accounts");
      }
    });

    it("passes when eligible", () => {
      expect(buildUnifiedFields({ ...base, yswsEligible: true }).ok).toBe(true);
    });

    // An upstream integration change must not be able to silently stop the whole
    // programme from shipping, so absence is not treated as a refusal.
    it("passes when HCA sent no flag at all", () => {
      expect(buildUnifiedFields({ ...base, yswsEligible: null }).ok).toBe(true);
    });
  });

  // The refusal asymmetry is the whole design: only a definitive negative
  // refuses, so our own network trouble can never block a good submission.
  describe("checkCodeUrlPublic", () => {
    const realFetch = globalThis.fetch;
    afterEach(() => {
      globalThis.fetch = realFetch;
    });
    const stub = (impl: (url: string, init?: RequestInit) => Promise<unknown>) => {
      globalThis.fetch = ((url: string, init?: RequestInit) =>
        impl(String(url), init)) as unknown as typeof fetch;
    };

    it("refuses a repository that is not publicly readable", async () => {
      stub(async () => new Response("", { status: 404 }));
      const r = await checkCodeUrlPublic("https://github.com/maker/private-thing");
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("not publicly accessible");
    });

    it("accepts a public repository", async () => {
      stub(async () => new Response("{}", { status: 200 }));
      expect((await checkCodeUrlPublic("https://github.com/maker/thing")).ok).toBe(true);
    });

    // Normalisation matters: Ari and Unified both fetch /owner/repo, so probing
    // a deep tree URL would test the wrong thing.
    it("probes the canonical owner/repo form for any github URL shape", async () => {
      let seen = "";
      stub(async (url) => {
        seen = url;
        return new Response("{}", { status: 200 });
      });
      await checkCodeUrlPublic("https://github.com/maker/thing/tree/main/src");
      expect(seen).toBe("https://api.github.com/repos/maker/thing");
    });

    it("strips a .git suffix", async () => {
      let seen = "";
      stub(async (url) => {
        seen = url;
        return new Response("{}", { status: 200 });
      });
      await checkCodeUrlPublic("https://github.com/maker/thing.git");
      expect(seen).toBe("https://api.github.com/repos/maker/thing");
    });

    it("accepts when the network itself fails, so a bad minute cannot block a push", async () => {
      stub(async () => {
        throw new Error("ECONNRESET");
      });
      expect((await checkCodeUrlPublic("https://github.com/maker/thing")).ok).toBe(true);
    });

    it("accepts on 429 and 5xx, which are not evidence of privacy", async () => {
      for (const status of [429, 500, 502, 503]) {
        stub(async () => new Response("", { status }));
        expect((await checkCodeUrlPublic("https://github.com/maker/thing")).ok).toBe(true);
      }
    });

    it("accepts a non-GitHub host that answers normally", async () => {
      let seen = "";
      stub(async (url) => {
        seen = url;
        return new Response("", { status: 200 });
      });
      expect((await checkCodeUrlPublic("https://codeberg.org/maker/thing")).ok).toBe(true);
      // Non-GitHub hosts are probed as given, with HEAD.
      expect(seen).toBe("https://codeberg.org/maker/thing");
    });

    it("refuses a non-GitHub host that 403s", async () => {
      stub(async () => new Response("", { status: 403 }));
      expect((await checkCodeUrlPublic("https://git.example.com/maker/thing")).ok).toBe(false);
    });
  });
