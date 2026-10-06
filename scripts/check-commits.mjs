import { execFileSync } from "node:child_process";

const KNOWN_TYPES = new Set([
  "feat", "fix", "chore", "docs", "style", "refactor", "perf", "test", "build",
  "ci", "revert", "improvement", "breaking",
]);

const HEADER = /^(?<type>[a-zA-Z]+)(?:\((?<scope>[^()\s]+)\))?(?<bang>!)?: (?<desc>\S.*)$/;

function git(args, opts = {}) {
  return execFileSync("git", args, { encoding: "utf8", ...opts });
}

function commitsToCheck() {
  const argv = process.argv.slice(2);
  const againstIdx = argv.indexOf("--against");
  const explicit = againstIdx !== -1 ? argv[againstIdx + 1] : argv[0];

  let base = explicit;
  if (!base) {
    for (const ref of [
      "origin/main", "origin/master", "refs/remotes/origin/HEAD",
    ]) {
      try {
        git(["rev-parse", "--verify", "--quiet", ref]);
        base = `${ref}`;
        break;
      } catch {}
    }
  }
  if (!base) {
    return parseLog(git(["log", "-50", "--format=%H%x1f%B%x1e"]));
  }
  return parseLog(git(["log", `${base}..HEAD`, "--format=%H%x1f%B%x1e"]));
}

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
