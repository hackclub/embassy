#!/usr/bin/env bun

import { prisma } from "../lib/prisma";
import { imagePublicBase } from "../lib/r2-public-url";
import {
  SettleApprovedError,
  settleApproved,
} from "../lib/services/settleApproved.service";

const submissionId = process.argv[2];
// ari's status endpoint omits review fields, so valid_zine is passed by hand
const validZine = process.argv.includes("--valid-zine");
if (!submissionId) {
  console.error("usage: bun run settle:approved <submissionId> [--valid-zine]");
  process.exit(1);
}
// without it no zine can be recognised, and the ship would be paid without the bonus for good
if (validZine && !imagePublicBase()) {
  console.error(
    "Refusing: --valid-zine needs R2_PUBLIC_URL or AUTH_URL, and both are blank. Nothing was paid.",
  );
  process.exit(1);
}

try {
  const result = await settleApproved({
    submissionId,
    validZine,
    allowDoubleDipReinstate: false,
    actor: { id: "ari", actorType: "SYSTEM" },
  });
  if (result.already) {
    console.log(JSON.stringify({ ok: true, already: true }));
  } else {
    const { id, title, credits, unified } = result;
    console.log(JSON.stringify({ ok: true, id, title, credits, unified }));
  }
} catch (error) {
  if (!(error instanceof SettleApprovedError)) throw error;
  console.error(error.message);
  await prisma.$disconnect();
  process.exit(1);
}
await prisma.$disconnect();
