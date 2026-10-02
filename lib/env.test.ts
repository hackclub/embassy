import { afterEach, describe, expect, it } from "bun:test";
import { validateEnv } from "./env";

const keys = [
  "DATABASE_URL", "AUTH_SECRET", "AUTH_URL", "AUTH_HCA_CLIENT_ID", "AUTH_HCA_CLIENT_SECRET",
  "FEATURE_ARI", "ARI_PROGRAM_ID", "ARI_SIGNING_SECRET", "ARI_WEBHOOK_SECRET",
  "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL",
] as const;
const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const k of keys) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

/** A complete, valid Ari-on production config; override per case. */
function base(over: Record<string, string> = {}) {
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, {
    DATABASE_URL: "postgresql://u:p@db.example.com:5432/d",
    AUTH_SECRET: "s".repeat(40),
    AUTH_URL: "https://embassy.hackclub.com",
    AUTH_HCA_CLIENT_ID: "id",
    AUTH_HCA_CLIENT_SECRET: "secret",
    FEATURE_ARI: "true",
    ARI_PROGRAM_ID: "p",
    ARI_SIGNING_SECRET: "s",
    ARI_WEBHOOK_SECRET: "w",
    R2_ACCOUNT_ID: "a",
    R2_ACCESS_KEY_ID: "k",
    R2_SECRET_ACCESS_KEY: "s",
    R2_BUCKET: "b",
    ...over,
  });
}

const imageIssues = () => validateEnv().issues.filter((i) => /image base|R2_PUBLIC_URL/.test(i));

describe("TRUST_PROXY is required in production", () => {
  // NODE_ENV is typed readonly by @types/node; validateEnv() reads it off
  // process.env, so swap it through a widened reference.
  const env = process.env as Record<string, string | undefined>;
  const savedNodeEnv = process.env.NODE_ENV;
  const savedTrustProxy = process.env.TRUST_PROXY;
  afterEach(() => {
    if (savedNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = savedNodeEnv;
    if (savedTrustProxy === undefined) delete env.TRUST_PROXY;
    else env.TRUST_PROXY = savedTrustProxy;
  });

  // Off => clientIpFrom returns a constant, so every per-IP quota shares one
  // Redis key and one visitor can lock everyone out of signing in for 15 minutes.
  it("rejects a production config that does not trust the proxy", () => {
    base();
    env.NODE_ENV = "production";
    delete env.TRUST_PROXY;
    expect(validateEnv().issues.join(" ")).toContain("TRUST_PROXY");
  });

  it("rejects an explicitly false TRUST_PROXY in production", () => {
    base({ TRUST_PROXY: "false" });
    env.NODE_ENV = "production";
    expect(validateEnv().issues.join(" ")).toContain("TRUST_PROXY");
  });

  it("accepts TRUST_PROXY=true or 1 in production", () => {
    for (const value of ["true", "1", "TRUE", " true "]) {
      base({ TRUST_PROXY: value });
      env.NODE_ENV = "production";
      expect(validateEnv().issues.join(" ")).not.toContain("TRUST_PROXY");
    }
  });

  it("stays quiet outside production, where loopback dev has no proxy", () => {
    base();
    env.NODE_ENV = "development";
    delete env.TRUST_PROXY;
    expect(validateEnv().issues.join(" ")).not.toContain("TRUST_PROXY");
  });
});

describe("R2_PUBLIC_URL is optional and defaults to the app's own origin", () => {
  it("accepts a fully valid config with no override", () => {
    base();
    expect(validateEnv().issues).toEqual([]);
  });

  it("treats a blank value as unset rather than rejecting it as a bad URL", () => {
    // Blank is how a .env file says "unset", and imagePublicBase() reads it that
    // way; rejecting it fails boot with a confusing "Invalid URL".
    base({ R2_PUBLIC_URL: "" });
    expect(validateEnv().issues).toEqual([]);
  });

  it("accepts a whitespace-only value as unset too", () => {
    base({ R2_PUBLIC_URL: "   " });
    expect(validateEnv().issues).toEqual([]);
  });

  it("still rejects a value that is present but not a URL", () => {
    base({ R2_PUBLIC_URL: "not a url" });
    expect(validateEnv().issues.join(" ")).toContain("R2_PUBLIC_URL");
  });

  it("honours an explicit public override", () => {
    base({ R2_PUBLIC_URL: "https://img.example.com" });
    expect(imageIssues()).toEqual([]);
  });

  it("catches a loopback base whether explicit or derived", () => {
    // Ari fetches thumbnail_url itself, so loopback means broken images for
    // every reviewed project and nothing in the UI can explain why.
    base({ R2_PUBLIC_URL: "http://localhost:3000/api/images" });
    expect(imageIssues().join(" ")).toContain("loopback");

    base({ AUTH_URL: "https://embassy.hackclub.com", R2_PUBLIC_URL: "" });
    delete process.env.R2_PUBLIC_URL;
    process.env.AUTH_URL = "http://127.0.0.1:3000";
    expect(imageIssues().join(" ")).toContain("loopback");
  });

  it("reports the missing image base when there is no origin to derive it from", () => {
    base({ R2_PUBLIC_URL: "" });
    delete process.env.R2_PUBLIC_URL;
    delete process.env.AUTH_URL;
    expect(imageIssues().join(" ")).toContain("no public image base");
  });

  it("still requires the R2 credentials themselves", () => {
    base();
    delete process.env.R2_BUCKET;
    expect(validateEnv().issues.join(" ")).toContain("R2_BUCKET is missing");
  });
});
