import { spawnSync } from "node:child_process";

type Advisory = {
  id: number;
  url: string;
  title: string;
  severity: string;
  vulnerable_versions?: string;
};

const SEVERITY_RANK: Record<string, number> = {
  info: 0,
  low: 1,
  moderate: 2,
  medium: 2,
  high: 3,
  critical: 4,
};

const ACCEPTED_UNFIXABLE: Record<
  string,
  { reason: string; reviewed: string; scope: string }
> = {
  "GHSA-VFJ7-8CJW-P6XM": {
    reason:
      "braces 3.0.3 is the latest published version, so no upgrade closes this. Reachable only through fast-glob > micromatch, which runs at BUILD/LINT time on glob patterns that come from this repo, never from user input and never in the production runtime closure. It is CWE-674 stack exhaustion (availability), triggered by an attacker-controlled glob pattern -- there is none here.",
    scope: "dev-only (shadcn, eslint-config-next)",
    reviewed: "2026-10-04",
  },
};

const args = process.argv.slice(2);
const levelIdx = args.indexOf("--level");
const LEVEL = levelIdx >= 0 ? (args[levelIdx + 1] ?? "high") : "high";
const minRank = SEVERITY_RANK[LEVEL] ?? 3;

const res = spawnSync("bun", ["audit", "--json"], {
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
});

if (res.error) {
  console.error(`sca-gate: could not run \`bun audit\`: ${res.error.message}`);
  process.exit(1);
}

let report: Record<string, Advisory[]>;
try {
  report = JSON.parse(res.stdout || "{}");
} catch {
  console.error("sca-gate: `bun audit --json` did not produce parseable JSON.");
  console.error(res.stdout || res.stderr || "(no output)");
  process.exit(1);
}

const all: { pkg: string; advisory: Advisory }[] = [];
for (const [pkg, advisories] of Object.entries(report)) {
  for (const advisory of advisories) all.push({ pkg, advisory });
}

const actionable: { pkg: string; advisory: Advisory }[] = [];
const accepted: { pkg: string; advisory: Advisory; meta: (typeof ACCEPTED_UNFIXABLE)[string] }[] = [];

for (const entry of all) {
  const ghsa = entry.advisory.url.match(/GHSA-[a-z0-9-]+/i)?.[0]?.toUpperCase();
  const meta = ghsa ? ACCEPTED_UNFIXABLE[ghsa] : undefined;
  if (meta) {
    accepted.push({ ...entry, meta });
    continue;
  }
  actionable.push(entry);
}

const blocking = actionable.filter(
  (e) => (SEVERITY_RANK[e.advisory.severity] ?? 0) >= minRank,
);

for (const { pkg, advisory, meta } of accepted) {
  console.warn(`sca-gate: ACCEPTED (no upstream fix) ${pkg}@* ${advisory.url}`);
  console.warn(`  scope:    ${meta.scope}`);
  console.warn(`  reason:   ${meta.reason}`);
  console.warn(`  reviewed: ${meta.reviewed}`);
}

const informational = actionable.filter(
  (e) => (SEVERITY_RANK[e.advisory.severity] ?? 0) < minRank,
);
if (informational.length) {
  console.log(`\nsca-gate: ${informational.length} advisory(ies) below the "${LEVEL}" threshold:`);
  for (const { pkg, advisory } of informational) {
    console.log(`  - ${pkg} ${advisory.severity}: ${advisory.url}`);
  }
}

if (blocking.length) {
  console.error(`\nsca-gate: FAILED — ${blocking.length} actionable advisory(ies) at or above "${LEVEL}":`);
  for (const { pkg, advisory } of blocking) {
    console.error(`  - ${pkg} ${advisory.severity}: ${advisory.url}`);
    console.error(`      ${advisory.title}`);
    if (advisory.vulnerable_versions) {
      console.error(`      vulnerable: ${advisory.vulnerable_versions}`);
    }
  }
  console.error(`\nFix with \`bun update <pkg>\`, or add a justified entry to`);
  console.error(`ACCEPTED_UNFIXABLE in scripts/sca-gate.ts if no fix exists.`);
  process.exit(1);
}

console.log(
  `\nsca-gate: PASS — no actionable advisories at or above "${LEVEL}"` +
    (accepted.length ? ` (${accepted.length} accepted with no upstream fix)` : ""),
);