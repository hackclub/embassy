import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { imagePublicBase, resolvePublicImageUrl } from "./r2-public-url";

const keys = ["R2_PUBLIC_URL", "AUTH_URL"] as const;
const old = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of keys) {
    if (old[k] === undefined) delete process.env[k];
    else process.env[k] = old[k];
  }
});

describe("image public base", () => {
  it("derives from AUTH_URL so the app's own origin can't drift", () => {
    delete process.env.R2_PUBLIC_URL;
    process.env.AUTH_URL = "https://embassy.hackclub.com";
    expect(imagePublicBase()).toBe("https://embassy.hackclub.com/api/images");
  });

  it("trims trailing slashes on both inputs", () => {
    delete process.env.R2_PUBLIC_URL;
    process.env.AUTH_URL = "https://embassy.hackclub.com//";
    expect(imagePublicBase()).toBe("https://embassy.hackclub.com/api/images");

    process.env.R2_PUBLIC_URL = "https://img.example.com/";
    expect(imagePublicBase()).toBe("https://img.example.com");
  });

  it("treats an empty override as unset rather than as a broken base", () => {
    process.env.R2_PUBLIC_URL = "   ";
    process.env.AUTH_URL = "https://embassy.hackclub.com";
    expect(imagePublicBase()).toBe("https://embassy.hackclub.com/api/images");
  });

  it("prefers an explicit override, e.g. a public bucket domain", () => {
    process.env.R2_PUBLIC_URL = "https://pub.example.com";
    process.env.AUTH_URL = "https://embassy.hackclub.com";
    expect(imagePublicBase()).toBe("https://pub.example.com");
  });

  it("returns null when neither source is usable", () => {
    delete process.env.R2_PUBLIC_URL;
    delete process.env.AUTH_URL;
    expect(imagePublicBase()).toBeNull();
  });
});

// Uploaded URLs freeze whatever origin existed at upload time. On localhost that
// produces a thumbnail Ari cannot fetch, and a ship that looks shipped but
// reviews with a broken image.
describe("resolvePublicImageUrl", () => {
  beforeEach(() => {
    delete process.env.R2_PUBLIC_URL;
    process.env.AUTH_URL = "https://embassy.hackclub.com";
  });

  it("re-points a loopback thumbnail at the current public base", () => {
    expect(
      resolvePublicImageUrl("http://localhost:3000/api/images/thumbnails/u1/abc.webp"),
    ).toBe("https://embassy.hackclub.com/api/images/thumbnails/u1/abc.webp");
  });

  it("handles every loopback spelling, including the IPv6 one", () => {
    for (const host of ["127.0.0.1", "0.0.0.0", "[::1]"]) {
      expect(resolvePublicImageUrl(`http://${host}:3000/api/images/thumbnails/u1/abc.webp`))
        .toBe("https://embassy.hackclub.com/api/images/thumbnails/u1/abc.webp");
    }
  });

  it("leaves a correctly-hosted thumbnail alone", () => {
    const good = "https://embassy.hackclub.com/api/images/thumbnails/u1/abc.webp";
    expect(resolvePublicImageUrl(good)).toBe(good);
  });

  it("leaves a deliberately external thumbnail alone", () => {
    // If the bucket later gets a public domain of its own, those URLs are right
    // and must not be rewritten back onto the app's proxy.
    const external = "https://pub.example.com/thumbnails/u1/abc.webp";
    expect(resolvePublicImageUrl(external)).toBe(external);
  });

  it("passes through null, empty and unparseable values", () => {
    expect(resolvePublicImageUrl(null)).toBeNull();
    expect(resolvePublicImageUrl(undefined)).toBeUndefined();
    expect(resolvePublicImageUrl("")).toBe("");
    expect(resolvePublicImageUrl("not a url")).toBe("not a url");
  });

  it("leaves a loopback URL alone when no public base is known", () => {
    // No AUTH_URL and no override: we can't know where to send it, and guessing
    // would be worse than the known-stale value.
    delete process.env.AUTH_URL;
    expect(resolvePublicImageUrl("http://localhost:3000/api/images/thumbnails/u1/abc.webp"))
      .toBe("http://localhost:3000/api/images/thumbnails/u1/abc.webp");
  });
});
