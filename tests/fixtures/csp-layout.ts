import { expect, mock } from "bun:test";

// Fonts are build-time transforms, unavailable in Bun; no auth/services imported.
mock.module("next/font/google", () => ({ Inter: () => ({}), Geist: () => ({}) }));
mock.module("next/font/local", () => ({ default: () => ({}) }));
let release!: () => void;
const incomingRequest = new Promise<void>((resolve) => { release = resolve; });
mock.module("next/server", () => ({ connection: () => incomingRequest }));
const { default: RootLayout } = await import("../../app/layout");
let rendered = false;
const rendering = Promise.resolve(RootLayout({ children: null })).then(() => { rendered = true; });
await Promise.resolve();
// A static root renders before any request exists, so its scripts cannot have
// the request's CSP nonce. The root must await connection before returning JSX.
expect(rendered).toBe(false);
release();
await rendering;
expect(rendered).toBe(true);
