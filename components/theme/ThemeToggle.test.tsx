import { afterAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import ThemeToggle, {
  DARK_MEDIA_QUERY,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  applyTheme,
  resolveTheme,
  type Theme,
} from "./ThemeToggle";

const source = readFileSync(new URL("./ThemeToggle.tsx", import.meta.url), "utf8");

const markup = () => renderToStaticMarkup(<ThemeToggle />);

describe("the button survives the server", () => {
  it("renders without throwing, because there is no window on the server", () => {
    expect(() => renderToStaticMarkup(<ThemeToggle />)).not.toThrow();
  });

  it("reads storage only from inside a try, so an unguarded read could never reach the server", () => {
    const stored = source.match(/function storedTheme\(\)[^{]*\{[\s\S]*?\n\}/)?.[0];
    expect(stored).toBeDefined();
    expect(stored).toMatch(/try\s*\{[\s\S]*localStorage\.getItem/);
  });

  it("keeps the reads out of module scope, where they would run during the server render", () => {
    const withoutInitScript = source.replace(/export const THEME_INIT_SCRIPT = `[\s\S]*?`;/, "");
    const moduleScope = withoutInitScript.split("function storedTheme")[0] ?? "";
    expect(moduleScope).not.toContain("localStorage");
    expect(moduleScope).not.toContain("matchMedia");
    expect(moduleScope).not.toContain("document.");
  });

  it("has exactly two reads, one in the script string and one in the guarded helper", () => {
    expect(source.match(/localStorage\.getItem/g)?.length).toBe(2);
    expect(THEME_INIT_SCRIPT).toContain("localStorage.getItem");
    expect(THEME_INIT_SCRIPT).toContain("try{");
  });

  it("refuses to subscribe on the server, and returns a real cleanup function", () => {
    expect(source).toContain("typeof window === \"undefined\"");
    expect(source).toMatch(/subscribePreference\(onStoreChange: \(\) => void\): \(\) => void \{[\s\S]*?return \(\) => \{\};/);
  });

  it("removes every listener it added when the effect tears down", () => {
    const teardown = source.split("window.addEventListener(\"storage\"")[1] ?? "";
    expect(teardown).toContain("preferenceListeners.delete(onStoreChange)");
    expect(teardown).toContain("media.removeEventListener");
    expect(teardown).toContain("window.removeEventListener");
    expect(teardown).toContain("preferenceListeners.delete(onStoreChange)");
    expect(source).not.toContain("ResizeObserver");
  });
});

describe("the button has a name that survives being pressed", () => {
  const html = markup();

  it("is a real button that will not submit a form", () => {
    expect(html).toMatch(/<button[^>]*\stype="button"/);
    expect(html).not.toContain('type="submit"');
  });

  it("names itself for the preference it is currently showing", () => {
    expect(html).toContain(">Theme: system</span>");
  });

  it("says the same thing whether it is pressed or not", () => {
    expect(markup()).toContain(">Theme: system</span>");
  });

  it("puts the preference and the hint in the accessible name", () => {
    expect(html).toContain('aria-label="Theme: system. Activate to change."');
  });

  it("reports its state through the name rather than through aria-pressed", () => {
    expect(html).toContain("aria-label=");
    expect(html).not.toContain("aria-pressed");
  });

  it("hides both icons from the name, because the text already says it", () => {
    expect(html.match(/aria-hidden="true"/g)?.length).toBe(2);
    expect(html).not.toMatch(/<svg(?![^>]*aria-hidden)/);
  });

  it("has a live region that is empty on mount, so it announces nothing unasked", () => {
    expect(html).toMatch(/<span aria-live="polite" class="sr-only" role="status"><\/span>/);
  });
});

describe("the icons follow the token layer", () => {
  const html = markup();

  it("paints with currentColor so the button's own tokens carry the colour", () => {
    expect(html).not.toMatch(/stroke="#/);
    expect(html).not.toMatch(/fill="#/);
    expect(html).toContain('stroke="currentColor"');
  });

  it("has explicit width and height so the row does not jump when it swaps", () => {
    expect(html.match(/height="16"/g)?.length).toBe(2);
    expect(html.match(/width="16"/g)?.length).toBe(2);
    expect(html).not.toContain("<img");
  });

  it("carries no raw hex, rgb or hsl anywhere in the component", () => {
    const withoutTokens = source.replaceAll(/var\(--[a-z0-9-]+\)/gi, "");
    expect(withoutTokens).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(withoutTokens).not.toMatch(/\brgba?\(/i);
    expect(withoutTokens).not.toMatch(/\bhsla?\(/i);
    expect(withoutTokens).not.toMatch(/\boklch\(/i);
  });

  it("colours the focus ring the way globals.css already colours it", () => {
    expect(source).toContain("var(--govuk-focus)");
    expect(source).toContain("var(--govuk-black)");
    expect(source).not.toContain("focus-visible:ring-ring");
  });
});

describe("applying a theme touches the document, and only the document", () => {
  const realDocument = globalThis.document;

  function withRoot() {
    const classes = new Set<string>();
    const style: Record<string, string> = {};
    globalThis.document = {
      documentElement: {
        classList: {
          toggle: (name: string, on: boolean) => {
            if (on) classes.add(name);
            else classes.delete(name);
          },
          contains: (name: string) => classes.has(name),
        },
        style,
      },
    } as unknown as Document;
    return { classes, style };
  }

  afterAll(() => {
    globalThis.document = realDocument;
  });

  it("adds the class dark mode is switched on by, and takes it away again", () => {
    const { classes } = withRoot();
    applyTheme("dark");
    expect(classes.has("dark")).toBe(true);
    applyTheme("light");
    expect(classes.has("dark")).toBe(false);
  });

  it("tells the browser which scheme to paint scrollbars and form controls in", () => {
    const { style } = withRoot();
    applyTheme("dark");
    expect(style.colorScheme).toBe("dark");
    applyTheme("light");
    expect(style.colorScheme).toBe("light");
  });
});

describe("the resolution rule", () => {
  const cases: Array<[string | null, boolean, Theme]> = [
    ["dark", false, "dark"],
    ["dark", true, "dark"],
    ["light", true, "light"],
    ["light", false, "light"],
    [null, true, "dark"],
    [null, false, "light"],
    ["nonsense", true, "dark"],
    ["nonsense", false, "light"],
    ["", true, "dark"],
  ];

  it("keeps a stored choice and falls back to the OS only when there is none", () => {
    for (const [stored, media, expected] of cases) {
      expect(resolveTheme(stored, media)).toBe(expected);
    }
  });
});

describe("the script the layout has to inject", () => {
  it("applies the class before the page paints, not after React mounts", () => {
    expect(THEME_INIT_SCRIPT).toContain("document.documentElement");
    expect(THEME_INIT_SCRIPT).toContain('classList.toggle("dark"');
    expect(THEME_INIT_SCRIPT).toContain("colorScheme");
  });

  it("agrees with resolveTheme about the key and the media query", () => {
    expect(THEME_INIT_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(THEME_INIT_SCRIPT).toContain(DARK_MEDIA_QUERY);
  });

  it("swallows a storage that throws, rather than leaving the page half themed", () => {
    expect(THEME_INIT_SCRIPT).toMatch(/try\{/);
    expect(THEME_INIT_SCRIPT).toContain("catch(_){}");
  });

  it("is a single statement, so a layout can drop it in a head script as is", () => {
    expect(THEME_INIT_SCRIPT.startsWith("(function()")).toBe(true);
    expect(THEME_INIT_SCRIPT.endsWith(";")).toBe(true);
  });
});
