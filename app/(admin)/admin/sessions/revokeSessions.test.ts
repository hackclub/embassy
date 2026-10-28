import { describe, expect, it, beforeEach } from "bun:test";

import { isAllowedOperator, isConfirmationPhrase } from "./revokeSessions";

beforeEach(() => {
  process.env.MASS_SIGNOUT_ALLOWED_EMAIL = "cloudglides@proton.me";
});

describe("the mass sign-out allowlist", () => {
  it("permits exactly the configured account", () => {
    expect(isAllowedOperator("cloudglides@proton.me")).toBe(true);
  });

  it("is not fooled by case or padding", () => {
    expect(isAllowedOperator("CloudGlides@Proton.ME")).toBe(true);
    expect(isAllowedOperator("  cloudglides@proton.me  ")).toBe(true);
  });

  it("refuses every other account, including near misses", () => {
    for (const email of [
      null,
      undefined,
      "",
      "cloudglides@protonmail.com",
      "someone@cloudglides@proton.me",
      "attacker@cloudglides@proton.me",
      "cloudglides@proton.me.evil.com",
      "xcloudglides@proton.me",
    ]) {
      expect(isAllowedOperator(email)).toBe(false);
    }
  });

  it("refuses everyone when no operator is configured", () => {
    process.env.MASS_SIGNOUT_ALLOWED_EMAIL = "";
    expect(isAllowedOperator("cloudglides@proton.me")).toBe(false);
    expect(isAllowedOperator("anyone@example.com")).toBe(false);
  });
});

describe("the confirmation phrase", () => {
  it("accepts the phrase however it is typed", () => {
    for (const typed of [
      "i am sure about this action",
      "I Am Sure About This Action",
      "  i am sure about this action  ",
      "i  am   sure about this action",
    ]) {
      expect(isConfirmationPhrase(typed)).toBe(true);
    }
  });

  it("refuses anything else, including close attempts", () => {
    for (const typed of [
      "",
      "yes",
      "i am sure",
      "i am sure about this action please",
      "i am sure about this  action!",
      "i am sure about this action.",
      "delete everything",
    ]) {
      expect(isConfirmationPhrase(typed)).toBe(false);
    }
  });
});
