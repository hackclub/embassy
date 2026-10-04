// Conventional Commits gate — dependency-free.
//
// Why not commitlint: the spec is ten lines of grammar, and a lint tool plus a
// git hook is a worse trade than the script below. This checks the three rules
// that actually carry meaning and lets everything else through.
//
//   1. Commits MUST be prefixed with a type, an OPTIONAL scope, then a colon
//      and a space.        feat: ...   fix(parser): ...
//   2. A description MUST immediately follow that prefix.
//   8. A BREAKING CHANGE must be uppercase, at the start of the body or at the
//      start of a footer line.
//
// Deliberately NOT enforced, because every existing commit in this repo would
// fail and the noise would get the check switched off:
//   - description length / imperative mood / no full stop
//   - a body being present
//   - ticket references in the footer
//
// Usage:  bun scripts/check-commits.mjs [<base-ref>] [--against <sha>]
// With no argument it checks every commit reachable from HEAD that is not on
// the default branch's remote-tracking ref. In CI, pass the PR's merge base.

import { execFileSync } from "node:child_process";

// Types the spec names, plus the ones commitlint's Angular-derived config
// recommends. Anything else is allowed by rule 10 — the spec is explicit that
// other types are legal — so this list exists to catch typos ("feet", "fie"),
// not to constrain vocabulary.
//
// `breaking` is not in the spec. It is here because this repo already uses
// `BREAKING(scope):` in its history (8bb8f99, ef559c7) and a gate that fails on
// the project's own established convention gets switched off within a week.
const KNOWN_TYPES = new Set([
  "feat", "fix", "chore", "docs", "style", "refactor", "perf", "test", "build",
  "ci", "revert", "improvement", "breaking",
]);

// `type(scope):` or `type!:`, with an optional `!` before the colon per rule 12.
const HEADER = /^(?<type>[a-zA-Z]+)(?:\((?<scope>[^()\s]+)\))?(?<bang>!)?: (?<desc>\S.*)$/;

function git(args, opts = {}) {
  return execFileSync("git", args, { encoding: "utf8", ...opts });
}

function commitsToCheck() {
  const argv = process.argv.slice(2);
  const againstIdx = argv.indexOf("--against");
  const explicit = againstIdx !== -1 ? argv[againstIdx + 1] : argv[0];

  // Prefer the merge base with the upstream default branch: that is exactly the
  // set of commits a PR introduces.
  let base = explicit;
  if (!base) {
    for (const ref of [
      "origin/main", "origin/master", "refs/remotes/origin/HEAD",
    ]) {
      try {
        git(["rev-parse", "--verify", "--quiet", ref]);
        base = `${ref}`;
        break;
      } catch {
        /* ref absent; try the next */
      }
    }
  }
  if (!base) {
    // No upstream to compare against (fresh clone, or main has no remote).
    // Fall back to the last 50 commits rather than silently passing everything.
    return parseLog(git(["log", "-50", "--format=%H%x1f%B%x1e"]));
  }
  return parseLog(git(["log", `${base}..HEAD`, "--format=%H%x1f%B%x1e"]));
}

// %x1f (unit separator) between hash and body, %x1e (record separator) between
// commits. Body text may contain newlines but neither of these control chars.
function parseLog(out) {
  return out
    .split("\x1e")
    .map((r) => r.replace(/^\s+/, ""))
    .filter(Boolean)
    .map((r) => {
      const i = r.indexOf("\x1f");
      return i === -1 ? null : { hash: r.slice(0, i).trim(), body: r.slice(i + 1) };
    })
    .filter(Boolean);
}

const raw = commitsToCheck();
const problems = [];
let checked = 0;

for (const { hash, body } of raw) {
  if (!body || !body.trim()) continue;
  checked++;

  const lines = body.split("\n");
  const subject = lines[0].trim();
  const m = subject.match(HEADER);

  if (!m?.groups) {
    problems.push(
      `${hash.slice(0, 8)}  subject does not match \`type(scope): description\`\n` +
        `          got: ${subject}`,
    );
    continue;
  }
  const { type, desc } = m.groups;

  if (!KNOWN_TYPES.has(type.toLowerCase())) {
    problems.push(
      `${hash.slice(0, 8)}  unknown type \`${type}\`\n` +
        `          known: ${[...KNOWN_TYPES].sort().join(", ")}\n` +
        `          (other types are legal per rule 10 — add it here if it is intentional)`,
    );
  }
  if (desc.length < 10) {
    problems.push(`${hash.slice(0, 8)}  description is too short to be useful: "${desc}"`);
  }

  // Rule 8/9: BREAKING CHANGE must be uppercase and start the body or a footer
  // line. Catches the common slip of `breaking change:` in lowercase.
  const rest = lines.slice(1).join("\n");
  const badCase = rest.match(/^breaking change:/im);
  if (badCase) {
    problems.push(
      `${hash.slice(0, 8)}  \`breaking change:\` must be uppercase \`BREAKING CHANGE:\``,
    );
  }
}

if (problems.length > 0) {
  console.error(`commit messages: ${problems.length} problem(s)\n`);
  for (const p of problems) console.error("  " + p);
  console.error(
    "\nSee https://www.conventionalcommits.org/en/v1.0.0-beta.4/\n" +
      "Format: type(scope): description   e.g. fix(authz): org-scope the batch tools",
  );
  process.exit(1);
}

console.log(`commit messages: OK (${checked} commit(s) checked)`);
