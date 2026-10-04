#!/usr/bin/env bun

import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";

const USAGE = `Usage:
  DATABASE_URL=... bun run set-superadmin -- --email <address> --yes

Flags:
  --email <address>  REQUIRED. The exact account to promote.
  --yes              REQUIRED. Confirms you have read the target printed below.
  --help             Show this message.

This script promotes one explicitly-named account to SUPERADMIN. It used to
promote the most recently created user when given no arguments, which meant a
bare \`bun set-superadmin\` against the wrong DATABASE_URL silently handed
god-mode to an arbitrary account. There is no implicit target.
`;

type Args = { email: string | null; confirmed: boolean };

function parseArgs(argv: string[]): Args {
  const args: Args = { email: null, confirmed: false };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else if (arg === "--email") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) {
        console.error("--email requires a value.\n\n" + USAGE);
        process.exit(1);
      }
      args.email = value;
    } else if (arg.startsWith("--email=")) {
      args.email = arg.slice("--email=".length);
    } else if (arg === "--yes" || arg === "-y") {
      args.confirmed = true;
    } else {
      console.error(`Unknown argument: ${arg}\n\n` + USAGE);
      process.exit(1);
    }
  }

  return args;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main() {
  // Same guard as prisma/seed.ts: promoting an account to SUPERADMIN against a
  // production database is legitimate (that's how the first one is created) but
  // must never happen as a side effect of a typo'd or unset DATABASE_URL.
  if (process.env.NODE_ENV === "production" && process.env.FORCE_SUPERADMIN !== "1") {
    fail(
      "Refusing to run against a production database (NODE_ENV=production).\n" +
        "Re-run with FORCE_SUPERADMIN=1 if you really mean to do this."
    );
  }

  const { email, confirmed } = parseArgs(process.argv.slice(2));

  if (!email) {
    fail("--email is required. There is no default target.\n\n" + USAGE);
  }
  if (!confirmed) {
    fail(
      "Refusing to promote without --yes.\n\n" +
        "Re-run with --yes once you have read the target details this prints."
    );
  }

  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    select: { id: true, email: true, name: true, role: true, createdAt: true },
  });

  if (!user) {
    fail(`No user found for email: ${email}. Nothing was changed.`);
  }

  // Print the resolved target BEFORE writing, so the operator can see exactly
  // which account is about to gain god-mode (and abort) rather than finding out
  // from the audit log afterwards.
  console.log("Resolved target:");
  console.log(`  id:       ${user.id}`);
  console.log(`  email:    ${user.email}`);
  console.log(`  name:     ${user.name ?? "(none)"}`);
  console.log(`  created:  ${user.createdAt.toISOString()}`);
  console.log(`  role now: ${user.role}`);
  console.log(`  role new: SUPERADMIN`);

  if (user.role === "SUPERADMIN") {
    console.log("\nAlready SUPERADMIN — no change made.");
    return;
  }

  const previousRole = user.role;

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { role: "SUPERADMIN" },
    select: { id: true, email: true, name: true, role: true },
  });

  console.log("\nUpdated to SUPERADMIN:", updated);

  // Audit the promotion. This is the whole point of using this script instead of
  // a raw `psql update`: app/actions/admin.ts writes a ROLE_CHANGED row for
  // every in-app role change, and a promotion made outside the app must be just
  // as traceable.
  //
  // lib/audit.ts resolves request context (ip, user-agent, request id) through
  // next/headers, which has no request scope in a CLI process and throws
  // "`headers` was called outside a request scope". So try the shared helper
  // first (correct redaction + logging when it is reachable), and fall back to
  // writing the row directly rather than leaving the promotion unaudited. The
  // fallback deliberately omits the raw email to keep the PII redaction that
  // auditLog() would otherwise apply.
  const auditParams = {
    entityType: "User",
    entityId: updated.id,
    action: "ROLE_CHANGED",
    actor: updated.id,
    actorType: "SYSTEM" as const,
    beforeValue: { role: previousRole },
    afterValue: { role: "SUPERADMIN" },
    description: `Role changed: ${previousRole} → SUPERADMIN via set-superadmin.ts (CLI)`,
  };

  try {
    await auditLog(auditParams);
    console.log("Audit row written via lib/audit auditLog().");
  } catch (err) {
    console.warn(
      `lib/audit auditLog() unavailable outside a Next request scope (${err instanceof Error ? err.message : String(err)}); writing the audit row directly.`
    );
    await prisma.auditLog.create({
      data: {
        entityType: auditParams.entityType,
        entityId: auditParams.entityId,
        action: auditParams.action,
        actor: auditParams.actor,
        actorType: auditParams.actorType,
        beforeValue: auditParams.beforeValue,
        afterValue: auditParams.afterValue,
        description: auditParams.description,
      },
    });
    console.log("Audit row written directly to AuditLog.");
  }
}

main()
  .catch((e) => {
    console.error("set-superadmin failed:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
