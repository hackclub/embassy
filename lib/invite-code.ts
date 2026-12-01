import { createHash } from "node:crypto";

export function hashInviteCode(code: string): string {
  return "sha256:" + createHash("sha256").update(code).digest("hex");
}
