import { afterEach, describe, expect, it } from "bun:test";
import { envFailureMessage, validateEnv } from "./env";

const keys = [
  "DATABASE_URL", "AUTH_SECRET", "AUTH_URL", "AUTH_HCA_CLIENT_ID", "AUTH_HCA_CLIENT_SECRET",
  "FEATURE_ARI", "ARI_PROGRAM_ID", "ARI_SIGNING_SECRET", "ARI_WEBHOOK_SECRET",
  "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL",
  "REDIS_URL", "PII_ENCRYPTION_KEY", "FEATURE_EMAIL", "EMAIL_PROVIDER", "LOOPS_API_KEY",
  "MAILPIT_URL", "TRUST_PROXY",
] as const;
const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const k of keys) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function base(over: Record<string, string> = {}) {
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, {
    DATABASE_URL: "postgresql://u:p@db.example.com:5432/d?sslmode=require",
    AUTH_SECRET: "dGVzdC1maXh0dXJlLXNlY3JldC1ub3QtYS1yZWFsLWtleS0zMmI=",
    AUTH_URL: "https://embassy.hackclub.com",
    AUTH_HCA_CLIENT_ID: "id",
    AUTH_HCA_CLIENT_SECRET: "hca-client-secret-4f8a2c1e9b7d",
    FEATURE_ARI: "true",
    ARI_PROGRAM_ID: "p",
    ARI_SIGNING_SECRET: "ariSigningSecret9d4c1b7e2a",
    ARI_WEBHOOK_SECRET: "w",
    R2_ACCOUNT_ID: "a",
    R2_ACCESS_KEY_ID: "k",
    R2_SECRET_ACCESS_KEY: "r2SecretAccessKey7e3f1a9c5b2d",
    R2_BUCKET: "b",
    PII_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    ...over,
  });
}

const imageIssues = () => validateEnv().issues.filter((i) => /image base|R2_PUBLIC_URL/.test(i));

describe("TRUST_PROXY is required in production", () => {
  const env = process.env as Record<string, string | undefined>;
  const savedNodeEnv = process.env.NODE_ENV;
  const savedTrustProxy = process.env.TRUST_PROXY;
  afterEach(() => {
    if (savedNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = savedNodeEnv;
    if (savedTrustProxy === undefined) delete env.TRUST_PROXY;
    else env.TRUST_PROXY = savedTrustProxy;
  });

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

describe("secrets must be real, not merely long", () => {
  it("rejects the literal shipped in .env.example", () => {
    base({ AUTH_SECRET: "generate-with-openssl-rand-base64-32" });
    expect(validateEnv().issues.join("\n")).toContain("placeholder");
  });

  it("rejects other placeholder shapes", () => {
    for (const bad of ["changeme-changeme-changeme-changeme", "your-secret-here", "REPLACE_ME_PLACEHOLDER"]) {
      base({ AUTH_SECRET: bad });
      expect(validateEnv().issues.join("\n")).toContain("AUTH_SECRET");
    }
  });

  it("rejects an empty AUTH_SECRET", () => {
    base({ AUTH_SECRET: "" });
    expect(validateEnv().issues.join("\n")).toContain("AUTH_SECRET");
  });

  it("rejects a long secret that does not carry enough entropy", () => {
    base({ AUTH_SECRET: Buffer.from("s".repeat(30)).toString("base64") });
    expect(validateEnv().issues.join("\n")).toContain("entropy");
  });

  it("accepts a genuine 32-byte secret", () => {
    base();
    expect(validateEnv().issues.filter((i) => i.includes("AUTH_SECRET"))).toEqual([]);
  });

  it("rejects a placeholder provider secret", () => {
    base({ AUTH_HCA_CLIENT_SECRET: "secret" });
    expect(validateEnv().issues.join("\n")).toContain("AUTH_HCA_CLIENT_SECRET");
  });
});

describe("transport guards", () => {
  it("requires sslmode on a non-loopback database", () => {
    base({ DATABASE_URL: "postgresql://u:p@db.example.com:5432/d" });
    expect(validateEnv().issues.join("\n")).toContain("sslmode");
  });

  it("does not require sslmode on loopback", () => {
    base({ DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/d" });
    expect(validateEnv().issues.join("\n")).not.toContain("sslmode");
  });

  it("requires rediss for a non-loopback Redis", () => {
    base({ REDIS_URL: "redis://:pw@cache.example.com:6379" });
    expect(validateEnv().issues.join("\n")).toContain("rediss");
  });

  it("stays quiet for an in-cluster service name", () => {
    base({
      DATABASE_URL: "postgresql://u:p@postgres.app.svc.cluster.local:5432/embassy",
      REDIS_URL: "redis://redis.app.svc.cluster.local:6379",
    });
    const issues = validateEnv().issues;
    expect(issues.filter((i) => /sslmode|rediss/.test(i))).toEqual([]);
  });

  it("stays quiet when the connection string has no scheme at all", () => {
    base({
      DATABASE_URL: "postgresql://u:p@postgres.app.svc.cluster.local:5432/embassy",
      REDIS_URL: "redis.app.svc.cluster.local:6379",
    });
    const issues = validateEnv().issues;
    expect(issues.filter((i) => /sslmode|rediss/.test(i))).toEqual([]);
  });

  it("still catches a scheme-less public Redis", () => {
    base({ REDIS_URL: "cache.example.com:6379" });
    expect(validateEnv().issues.join("\n")).toContain("rediss");
  });

  it("still catches an unparseable value rather than waving it through", () => {
    base({ DATABASE_URL: "://///", REDIS_URL: "://///" });
    const transport = validateEnv().issues.filter((i) => /sslmode|rediss/.test(i));
    expect(transport.length).toBe(2);
  });

  it("still catches a public host that merely looks internal", () => {
    base({ DATABASE_URL: "postgresql://u:p@db.svc.cluster.local.evil.example:5432/d" });
    expect(validateEnv().issues.join("\n")).toContain("sslmode");
  });

  it("treats a bare single label host as an in-cluster service name", () => {
    base({ DATABASE_URL: "postgresql://u:p@postgres:5432/d", REDIS_URL: "redis://redis:6379" });
    const transport = validateEnv().issues.filter((i) => /sslmode|rediss/.test(i));
    expect(transport).toEqual([]);
  });

  it("still catches a public host whose name merely ends in a private suffix", () => {
    base({ REDIS_URL: "redis://cache.example.local.attacker.net:6379" });
    expect(validateEnv().issues.join("\n")).toContain("rediss");
  });
});

describe("PII_ENCRYPTION_KEY is required when PII is written", () => {
  const env = process.env as Record<string, string | undefined>;
  const savedFeature = env.FEATURE_RECIPIENT;
  afterEach(() => {
    if (savedFeature === undefined) delete env.FEATURE_RECIPIENT;
    else env.FEATURE_RECIPIENT = savedFeature;
  });

  it("is fatal when recipient details are enabled and no key is set", () => {
    base({ PII_ENCRYPTION_KEY: "", FEATURE_ARI: "false" });
    env.FEATURE_RECIPIENT = "true";
    expect(validateEnv().issues.join("\n")).toContain("PII_ENCRYPTION_KEY");
  });

  it("is fatal with the flag unset, because the app treats unset as enabled", () => {
    base({ PII_ENCRYPTION_KEY: "", FEATURE_ARI: "false" });
    delete env.FEATURE_RECIPIENT;
    expect(validateEnv().issues.join("\n")).toContain("PII_ENCRYPTION_KEY");
  });

  it("stays quiet when recipient details are explicitly off and nothing else needs the key", () => {
    base({ PII_ENCRYPTION_KEY: "", FEATURE_ARI: "false" });
    env.FEATURE_RECIPIENT = "false";
    delete env.AUTH_HACKATIME_CLIENT_ID;
    delete env.AUTH_LAPSE_CLIENT_ID;
    expect(validateEnv().issues.filter((i) => i.includes("PII_ENCRYPTION_KEY"))).toEqual([]);
  });

  it("still demands the key when Hackatime or Lapse is linked, whatever the recipient flag says", () => {
    for (const flag of ["true", "false"]) {
      base({ PII_ENCRYPTION_KEY: "", FEATURE_ARI: "false", AUTH_HACKATIME_CLIENT_ID: "id" });
      env.FEATURE_RECIPIENT = flag;
      expect(validateEnv().issues.join("\n")).toContain("PII_ENCRYPTION_KEY");
    }
  });

  it("accepts a well-formed 32-byte key", () => {
    base({ PII_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") });
    env.FEATURE_RECIPIENT = "true";
    expect(validateEnv().issues.filter((i) => i.includes("PII_ENCRYPTION_KEY"))).toEqual([]);
  });
});

describe("email is opt-in: no provider required unless FEATURE_EMAIL=true", () => {
  const env = process.env as Record<string, string | undefined>;
  const savedNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    if (savedNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = savedNodeEnv;
  });

  it("boots in production with email off and mailpit defaults", () => {
    base({ FEATURE_EMAIL: "false", EMAIL_PROVIDER: "mailpit", TRUST_PROXY: "true" });
    delete env.LOOPS_API_KEY;
    // MAILPIT_URL omitted from base() is enough: schema defaults it and the
    // provider check is skipped when FEATURE_EMAIL=false. Explicitly deleting
    // here would only mutate a key the helper preserved, not the test env.
    env.NODE_ENV = "production";
    const emailIssues = validateEnv().issues.filter((i) => /EMAIL_PROVIDER|LOOPS|FEATURE_EMAIL|mailpit/i.test(i));
    expect(emailIssues).toEqual([]);
  });

  it("still rejects mailpit in production when email is enabled", () => {
    base({ FEATURE_EMAIL: "true", EMAIL_PROVIDER: "mailpit", TRUST_PROXY: "true" });
    env.NODE_ENV = "production";
    expect(validateEnv().issues.join("\n")).toMatch(/FEATURE_EMAIL=true.*mailpit/i);
  });

  it("accepts loops with a key when email is enabled", () => {
    base({
      FEATURE_EMAIL: "true",
      EMAIL_PROVIDER: "loops",
      LOOPS_API_KEY: "loops-api-key-9f8a2c1e7b4d6a0c3e5f",
      TRUST_PROXY: "true",
    });
    env.NODE_ENV = "production";
    const emailIssues = validateEnv().issues.filter((i) => /EMAIL_PROVIDER|LOOPS|FEATURE_EMAIL|mailpit/i.test(i));
    expect(emailIssues).toEqual([]);
  });

  it("rejects loops without a key when email is enabled", () => {
    base({ FEATURE_EMAIL: "true", EMAIL_PROVIDER: "loops", TRUST_PROXY: "true" });
    delete env.LOOPS_API_KEY;
    env.NODE_ENV = "production";
    expect(validateEnv().issues.join("\n")).toContain("LOOPS_API_KEY");
  });
});

describe("the failure message stays readable in an error tracker", () => {
  it("never puts a newline in it, because an error tracker titles on the first line", () => {
    const message = envFailureMessage(["AUTH_SECRET: too short", "TRUST_PROXY: required"]);
    expect(message).not.toContain("\n");
    expect(message.startsWith("Invalid environment: ")).toBe(true);
  });

  it("names every offending variable, not just the first", () => {
    const message = envFailureMessage(["AUTH_SECRET: too short", "TRUST_PROXY: required"]);
    expect(message).toContain("AUTH_SECRET");
    expect(message).toContain("TRUST_PROXY");
  });

  it("separates problems so a reader can count them", () => {
    const message = envFailureMessage(["A: one", "B: two", "C: three"]);
    expect(message.slice("Invalid environment: ".length).split(" | ")).toHaveLength(3);
  });

  it("produces the same message the real production config produces", () => {
    const env = process.env as Record<string, string | undefined>;
    base({ AUTH_SECRET: "changeme-changeme-changeme-changeme" });
    delete env.TRUST_PROXY;
    const saved = env.NODE_ENV;
    env.NODE_ENV = "production";
    try {
      const { issues } = validateEnv();
      expect(issues.length).toBeGreaterThanOrEqual(2);
      expect(envFailureMessage(issues)).not.toContain("\n");
    } finally {
      if (saved === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = saved;
    }
  });
});
