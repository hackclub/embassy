import { expect, mock } from "bun:test";

mock.module("next/font/google", () => ({ Inter: () => ({}), Geist: () => ({}) }));
mock.module("next/font/local", () => ({ default: () => ({}) }));
let release!: () => void;
const incomingRequest = new Promise<void>((resolve) => { release = resolve; });
mock.module("next/server", () => ({ connection: () => incomingRequest }));
const { default: RootLayout } = await import("../../app/layout");
let rendered = false;
const rendering = Promise.resolve(RootLayout({ children: null })).then(() => { rendered = true; });
await Promise.resolve();
expect(rendered).toBe(false);
release();
await rendering;
expect(rendered).toBe(true);
