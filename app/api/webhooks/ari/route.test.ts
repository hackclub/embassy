import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { AriReview } from "@hackclub/ari";
import { ARI_PENDING_PHASES } from "@/lib/ari-phases";
import { reviewerJustification } from "@/lib/ari-review-fields";

const ROUTE_DIR = join(import.meta.dir);
const MODULE_DIR = join(ROUTE_DIR, "..", "..", "..", "..", "lib", "review-webhook");
const source = ["shared", "apply", "approved", "stage", "v2", "deliver"]
  .map((name) => readFileSync(join(MODULE_DIR, `${name}.ts`), "utf8"))
  .join("\n");

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...routeFiles(full));
    else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts"))
      out.push(full);
  }
  return out;
}

describe("ari webhook hygiene", () => {
  it("writes no diagnostic to the console", () => {
    for (const file of [...routeFiles(ROUTE_DIR), ...routeFiles(MODULE_DIR)]) {
      const hits = readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => /console\.(warn|error|log|info|debug)\(/.test(line));
      expect({ file, hits }).toEqual({ file, hits: [] });
    }
  });

  it("holds no source comment", () => {
    const hits = source
      .split("\n")
      .filter((line) => /(^|[^:"'`])\/\//.test(line));
    expect(hits).toEqual([]);
  });

  it("writes only phases the ari sdk declares", () => {
    const declared = readFileSync(
      join(
        import.meta.dir,
        "..",
        "..",
        "..",
        "..",
        "node_modules",
        "@hackclub",
        "ari",
        "dist",
        "types.d.ts",
      ),
      "utf8",
    );
    const union =
      declared.match(/export type AriShipPhase =([^;]+);/)?.[1] ?? "";
    const phases = new Set(
      [...union.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]),
    );
    expect(phases.size).toBeGreaterThan(0);

    const written = new Set(
      [...source.matchAll(/ariPhase:\s*"([a-z_]+)"/g)].map((match) => match[1]),
    );
    expect([...written]).toEqual(["reviewed"]);
    for (const phase of written) expect(phases.has(phase)).toBe(true);
  });

  it("maps a requeue to a phase the maker may resend from, and a revert to a finished review", () => {
    const mapping = source.slice(
      source.indexOf("function resetPhase"),
      source.indexOf("async function handleEvent"),
    );
    expect(
      [...mapping.matchAll(/return \{ phase: "([a-z_]+)"/g)].map(
        (match) => match[1],
      ),
    ).toEqual(["reviewed", "review"]);
    expect(mapping).toContain('"review.requeued"');
    expect(ARI_PENDING_PHASES.has("review")).toBe(true);
    expect(ARI_PENDING_PHASES.has("requeued")).toBe(false);
  });
});

describe("the fraud branch", () => {
  const branch = source.slice(
    source.indexOf('case "review.fraud"'),
    source.indexOf('case "ship.updated"'),
  );

  it("exists as its own case, so a verdict cannot fall through to a no-op", () => {
    expect(branch.length).toBeGreaterThan(0);
    expect(branch).toContain("fraudRecord");
  });

  it("moves no money, in either direction", () => {
    expect(branch).not.toContain("addCredits");
    expect(branch).not.toContain("reverseSubmissionCredits");

    const written = branch.slice(
      branch.indexOf("data: {"),
      branch.indexOf("});", branch.indexOf("data: {")),
    );
    expect(written).toContain("ariFraudCheckedAt");
    for (const field of [
      "creditsAwarded",
      "creditsBalance",
      "status:",
      "reviewReason",
    ]) {
      expect(written).not.toContain(field);
    }
  });

  it("records the verdict, the score and the checks on the submission", () => {
    expect(branch).toContain("ariFraudCheckedAt");
    expect(branch).toContain("...record");
  });

  it("leaves a passed verdict out of the audit trail", () => {
    expect(branch).toContain('event.fraud.verdict !== "failed"');
    expect(branch).toContain("return null");
  });

  it("audits a failed verdict under an action the admin panel can be told about", () => {
    expect(branch).toContain("SUBMISSION_FRAUD_FAILED");
  });

  it("records the settlement state, because a verdict can land either side of an approval", () => {
    expect(branch).toContain("statusAtFraudCheck");
    expect(branch).toContain("creditsAwardedAtFraudCheck");
  });

  it("says the trust score may not have been reported at all", () => {
    expect(branch).toContain("not reported");
  });
});

function review(justification: AriReview["justification"]): AriReview {
  return { note_to_maker: "", reviewer: null, justification };
}

describe("reviewerJustification", () => {
  it("keeps the reviewer's technical features and Hackatime line as they arrived", () => {
    const stored = reviewerJustification(
      review({
        technical_features: "Raytracer from scratch in C++ with a BVH.",
        hackatime_projects:
          "demo 7/20/2026-7/22/2026, demo-2 7/21/2026-7/23/2026",
      }),
    );
    expect(stored).toEqual({
      ariTechnicalFeatures: "Raytracer from scratch in C++ with a BVH.",
      ariHackatimeProjects:
        "demo 7/20/2026-7/22/2026, demo-2 7/21/2026-7/23/2026",
    });
  });

  it("stores nothing when Ari sent no justification at all", () => {
    expect(reviewerJustification(review(undefined))).toEqual({});
    expect(reviewerJustification(review({}))).toEqual({});
  });

  it("leaves a recorded value alone rather than clearing it with a blank one", () => {
    for (const blank of ["", "   ", "\n\t"]) {
      expect(
        reviewerJustification(
          review({
            technical_features: blank,
            hackatime_projects: blank,
            deflation_reason: blank,
          }),
        ),
      ).toEqual({});
    }
  });

  it("stores the reviewer's deflation reason and nothing the push does not read", () => {
    const stored = reviewerJustification(
      review({
        hackatime_projects: "demo",
        hackatime_user_id: "12345",
        lapse_links: "https://lapse.hackclub.com/timelapse/abc",
        technical_features: "A BVH and a physically based material model.",
        deflation_reason: "Cut two README edits.",
        time_evidence: "6 commits",
        supporting_evidence: "a timelapse",
        hours_reasoning: "35h to 33h",
        additional_justification: "no Lapse used",
        unified_db_record: "rec123",
      }),
    );
    expect(Object.keys(stored).sort()).toEqual([
      "ariAdditionalJustification",
      "ariDeflationReason",
      "ariHackatimeProjects",
      "ariHoursReasoning",
      "ariLapseLinks",
      "ariTechnicalFeatures",
    ]);
    expect(stored.ariDeflationReason).toBe("Cut two README edits.");
    expect(stored.ariHoursReasoning).toBe("35h to 33h");
    expect(stored.ariAdditionalJustification).toBe("no Lapse used");
  });
});

describe("the zine bonus on approval", () => {
  const branch = readFileSync(join(MODULE_DIR, "approved.ts"), "utf8").replace(
    /\s+/g,
    " ",
  );
  const settleSource = readFileSync(
    join(
      ROUTE_DIR,
      "..",
      "..",
      "..",
      "..",
      "lib",
      "services",
      "settleApproved.service.ts",
    ),
    "utf8",
  );

  it("pays the zine rate only when the reviewer ticked valid_zine and payouts are on", () => {
    expect(branch).toContain(
      "zineBonusFor( tx, reviewMarksValidZine(event.review.fields), submission.projectId, )",
    );
    expect(branch).toContain(
      "creditsForHours(creditedHours, { hasZine: zineBonus })",
    );
  });

  it("snapshots the rate on the same update that records the credits", () => {
    expect(branch).toContain(
      "creditsAwarded: credits, zineBonus: zineBonus && credits > 0, reviewedById: null",
    );
  });

  it("keeps the settle script on the same rule", () => {
    expect(settleSource).toContain(
      "const zineBonus = await zineBonusFor(tx, validZine, submission.projectId);",
    );
    expect(settleSource).toContain(
      "creditsForHours(creditedHours, { hasZine: zineBonus })",
    );
    expect(settleSource).toContain("zineBonus: zineBonus && credits > 0");
  });
});
