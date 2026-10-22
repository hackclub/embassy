import { expect, mock } from "bun:test";

mock.module("next/font/google", () => ({ Inter: () => ({}), Geist: () => ({}) }));
mock.module("next/font/local", () => ({ default: () => ({}) }));
let release!: () => void;
const incomingRequest = new Promise<void>((resolve) => { release = resolve; });
mock.module("next/server", () => ({ connection: () => incomingRequest }));
mock.module("next/headers", () => ({
  headers: async () => new Headers({ "x-nonce": "request-nonce" }),
}));
const { default: RootLayout } = await import("../../app/layout");
let rendered = false;
let tree!: Awaited<ReturnType<typeof RootLayout>>;
const rendering = Promise.resolve(RootLayout({ children: null })).then((result) => {
  rendered = true;
  tree = result;
});
await Promise.resolve();
expect(rendered).toBe(false);
release();
await rendering;
expect(rendered).toBe(true);

const children = (element: { props: { children?: unknown } }): unknown[] =>
  Array.isArray(element.props.children) ? element.props.children : [element.props.children];
const head = children(tree)[0] as { props: { children?: unknown } };
const themeScript = children(head)[0] as { type: string; props: { nonce?: string } };
expect(themeScript.type).toBe("script");
expect(themeScript.props.nonce).toBe("request-nonce");
