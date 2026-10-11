import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  imagePublicBase,
  isSelfHostedImageUrl,
  resolvePublicImageUrl,
} from "./r2-public-url";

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
    delete process.env.AUTH_URL;
    expect(resolvePublicImageUrl("http://localhost:3000/api/images/thumbnails/u1/abc.webp"))
      .toBe("http://localhost:3000/api/images/thumbnails/u1/abc.webp");
  });
});

describe("isSelfHostedImageUrl", () => {
  beforeEach(() => {
    delete process.env.R2_PUBLIC_URL;
    process.env.AUTH_URL = "https://embassy.hackclub.com";
  });

  it("recognises a URL served by our own /api/images route", () => {
    const url =
      "https://embassy.hackclub.com/api/images/shop/cmuvzy24g0003019e9g30g8r0/b666fcabf5dc4121972c7b006cc05e65.webp";
    expect(isSelfHostedImageUrl(url)).toBe(true);
  });

  it("recognises a root-relative image path", () => {
    expect(isSelfHostedImageUrl("/api/images/shop/u1/b666fcabf5dc4121972c7b006cc05e65.webp")).toBe(
      true,
    );
  });

  it("leaves a real CDN host alone, since the optimizer can reach that", () => {
    process.env.R2_PUBLIC_URL = "https://img.example.com";
    expect(isSelfHostedImageUrl("https://img.example.com/shop/u1/abc.webp")).toBe(false);
    expect(isSelfHostedImageUrl("https://cdn.other.example/shop/u1/abc.webp")).toBe(false);
  });

  it("uses the explicit origin over the env base when one is given", () => {
    expect(
      isSelfHostedImageUrl("https://staging.example.com/api/images/shop/u1/a.webp", "https://staging.example.com"),
    ).toBe(true);
    expect(
      isSelfHostedImageUrl("https://staging.example.com/api/images/shop/u1/a.webp", "https://embassy.hackclub.com"),
    ).toBe(false);
  });

  it("treats a null, empty or unparseable URL as not self-hosted", () => {
    expect(isSelfHostedImageUrl(null)).toBe(false);
    expect(isSelfHostedImageUrl(undefined)).toBe(false);
    expect(isSelfHostedImageUrl("")).toBe(false);
    expect(isSelfHostedImageUrl("not a url")).toBe(false);
  });

  it("is false when no public base can be derived", () => {
    delete process.env.AUTH_URL;
    expect(isSelfHostedImageUrl("https://embassy.hackclub.com/api/images/shop/u1/a.webp")).toBe(false);
  });

  it("is true for a loopback image URL while developing", () => {
    process.env.AUTH_URL = "http://localhost:3000";
    delete process.env.R2_PUBLIC_URL;
    expect(isSelfHostedImageUrl("http://localhost:3000/api/images/shop/u1/a.webp")).toBe(true);
  });
});
