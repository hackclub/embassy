import { afterEach, describe, expect, it } from "bun:test";
import { imagePublicBase } from "./r2-public-url";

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
