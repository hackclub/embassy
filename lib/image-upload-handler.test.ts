import { describe, expect, it } from "bun:test";
import { handleImageUpload, type UploadDependencies } from "./image-upload-handler";

function harness(overrides: Partial<UploadDependencies> = {}) {
  let writes = 0;
  const quotas: string[] = [];
  const deps: UploadDependencies = {
    getUser: async () => ({ id: "authenticated-user" }),
    isEnabled: () => true,
    checkIp: async () => { quotas.push("ip"); return { allowed: true }; },
    checkUser: async (id) => { quotas.push(id); return { allowed: true }; },
    store: async ({ userId, prefix, body }) => {
      writes++; expect(userId).toBe("authenticated-user"); expect(prefix).toBe("journals"); expect(body.toString()).toBe("image");
      return "https://images.test/journals/authenticated-user/random.webp";
    },
    ...overrides,
  };
  return { deps, quotas, writes: () => writes };
}
function req(headers: Record<string,string> = {}) {
  return new Request("https://app.test/api/uploads", { method: "POST", headers: { "content-type": "application/octet-stream", "x-upload-prefix": "journals", ...headers }, body: "image" });
}
describe("authenticated bounded upload handler", () => {
  it("uses the authenticated identity, requires both quotas and returns only a public URL", async () => {
    const h = harness();
    const result = await handleImageUpload(req({ "x-user-id": "attacker" }), h.deps);
    expect(result.status).toBe(200);
    expect(Object.keys(await result.json())).toEqual(["publicUrl"]);
    expect(h.quotas).toEqual(["ip", "authenticated-user"]);
    expect(h.writes()).toBe(1);
  });
  it("rejects unauthenticated requests before reading their body", async () => {
    const h = harness({ getUser: async () => null }); const r = req();
    expect((await handleImageUpload(r, h.deps)).status).toBe(401);
    expect(r.bodyUsed).toBe(false); expect(h.writes()).toBe(0);
  });
  it("fails closed for either unavailable or exhausted quota without reading the body", async () => {
    for (const check of ["checkIp", "checkUser"] as const) {
      for (const degraded of [true, false]) {
        const h = harness({ [check]: async () => ({ allowed: degraded, degraded }) }); const r = req();
        expect((await handleImageUpload(r, h.deps)).status).toBe(degraded ? 503 : 429);
        expect(r.bodyUsed).toBe(false); expect(h.writes()).toBe(0);
      }
    }
  });
  it("rejects multipart, SVG content types and arbitrary prefixes before reading bytes", async () => {
    for (const headers of [{ "content-type": "multipart/form-data" }, { "content-type": "image/svg+xml" }, { "x-upload-prefix": "../public" }] as Record<string, string>[]) {
      const h = harness(); const r = req(headers);
      expect((await handleImageUpload(r, h.deps)).status).toBe(400);
      expect(r.bodyUsed).toBe(false); expect(h.writes()).toBe(0);
    }
  });
  it("rejects cross-origin browser requests", async () => {
    const h = harness();
    expect((await handleImageUpload(req({ origin: "https://evil.test" }), h.deps)).status).toBe(403);
    expect(h.writes()).toBe(0);
  });
  it("accepts a same-origin upload when the request URL is the internal origin", async () => {
    const savedAuthUrl = process.env.AUTH_URL;
    const savedTrust = process.env.TRUST_PROXY;
    process.env.AUTH_URL = "https://embassy.hackclub.com";
    process.env.TRUST_PROXY = "true";
    try {
      const h = harness();
      const behindProxy = new Request("http://localhost:3000/api/uploads", {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "x-upload-prefix": "journals",
          origin: "https://embassy.hackclub.com",
          host: "localhost:3000",
          "x-forwarded-host": "embassy.hackclub.com",
          "x-forwarded-proto": "https",
        },
        body: "image",
      });
      const result = await handleImageUpload(behindProxy, h.deps);
      expect(result.status).toBe(200);
      expect(h.writes()).toBe(1);
    } finally {
      if (savedAuthUrl === undefined) delete process.env.AUTH_URL; else process.env.AUTH_URL = savedAuthUrl;
      if (savedTrust === undefined) delete process.env.TRUST_PROXY; else process.env.TRUST_PROXY = savedTrust;
    }
  });
  it("still rejects an attacker whose Origin is not ours, even with forwarded headers", async () => {
    const savedAuthUrl = process.env.AUTH_URL;
    const savedTrust = process.env.TRUST_PROXY;
    process.env.AUTH_URL = "https://embassy.hackclub.com";
    process.env.TRUST_PROXY = "true";
    try {
      const h = harness();
      const spoofed = new Request("http://localhost:3000/api/uploads", {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "x-upload-prefix": "journals",
          origin: "https://evil.test",
          host: "localhost:3000",
          "x-forwarded-host": "embassy.hackclub.com",
          "x-forwarded-proto": "https",
        },
        body: "image",
      });
      expect((await handleImageUpload(spoofed, h.deps)).status).toBe(403);
      expect(h.writes()).toBe(0);
    } finally {
      if (savedAuthUrl === undefined) delete process.env.AUTH_URL; else process.env.AUTH_URL = savedAuthUrl;
      if (savedTrust === undefined) delete process.env.TRUST_PROXY; else process.env.TRUST_PROXY = savedTrust;
    }
  });
  it("does not expose storage errors", async () => {
    const h = harness({ store: async () => { throw new Error("secret bucket key"); } });
    const response = await handleImageUpload(req(), h.deps);
    expect(response.status).toBe(500); expect(await response.text()).not.toContain("secret");
  });
});
