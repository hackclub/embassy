import { afterEach, expect, test } from "bun:test";
import { platformForNewShip, platformHolding } from "./review-platform";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

function thesisEnv(webhookSecret: string): void {
  process.env.FEATURE_THESIS = "true";
  process.env.THESIS_URL = "https://thesis.example.test";
  process.env.THESIS_PROGRAM_ID = "program";
  process.env.THESIS_SIGNING_SECRET = "signing";
  process.env.THESIS_WEBHOOK_SECRET = webhookSecret;
}

test("thesis needs its webhook secret before it takes new ships", () => {
  process.env.FEATURE_ARI = "false";
  thesisEnv("");
  expect(platformForNewShip()).toBeNull();
  thesisEnv("secret");
  expect(platformForNewShip()).toBe("thesis");
});

test("a row from before the cutover is held by ari, a blank one by nobody", () => {
  expect(
    platformHolding({ reviewPlatform: null, ariSubmissionId: "ari-1" }),
  ).toBe("ari");
  expect(
    platformHolding({ reviewPlatform: null, ariSubmissionId: null }),
  ).toBeNull();
  expect(
    platformHolding({ reviewPlatform: "thesis", ariSubmissionId: "TH-1" }),
  ).toBe("thesis");
});
