import { Ari } from "@hackclub/ari";

export function isAriEnabled(): boolean {
  return (
    (process.env.FEATURE_ARI ?? "").trim().toLowerCase() === "true" &&
    Boolean(process.env.ARI_PROGRAM_ID) &&
    Boolean(process.env.ARI_SIGNING_SECRET) &&
    Boolean(process.env.ARI_WEBHOOK_SECRET)
  );
}

export function getAriClient(): Ari | null {
  if (!isAriEnabled()) return null;
  return new Ari({
    programId: process.env.ARI_PROGRAM_ID!,
    signingSecret: process.env.ARI_SIGNING_SECRET!,
  });
}
