/**
 * Footer-only verification for the Embassy landing page.
 *
 * Usage: node scripts/check-footer.mjs [--url=http://127.0.0.1:3000/]
 * Screenshots: ./screenshots/footer-{375,768,1440}.png (footer element).
 */
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const URL = String(args.url ?? "http://127.0.0.1:3000/");
const WIDTHS = [375, 768, 1440];

await mkdir("screenshots", { recursive: true });

const browser = await chromium.launch();
let failures = 0;
const fail = (w, msg) => {
  failures++;
  console.log(`  FAIL [${w}] ${msg}`);
};
const pass = (w, msg) => console.log(`  PASS [${w}] ${msg}`);

/** Runs inside the page. Returns failures as plain objects. */
const AUDIT = () => {
  const problems = [];
  const foot = document.querySelector("footer.ft");
  if (!foot) return { problems: [{ check: "footer-missing", detail: "no footer.ft" }] };

  // Page container: the hero's centered max-w-5xl block.
  const pageBox =
    document.querySelector("main .mx-auto") ??
    document.querySelector("main [class*='max-w-5xl']") ??
    document.querySelector("main > *");
  const pr = pageBox.getBoundingClientRect();
  const pcs = getComputedStyle(pageBox);
  const padL = parseFloat(pcs.paddingLeft);
  const padR = parseFloat(pcs.paddingRight);
  const refLeft = pr.left + padL;
  const contentW = pageBox.clientWidth - padL - padR;

  const leftOf = (el) => {
    const r = el.getBoundingClientRect();
    return r.left + parseFloat(getComputedStyle(el).paddingLeft);
  };

  // (1) left edges match the page container's content edge within 4px.
  const edgeEls = {
    "links-left": foot.querySelector(".ft-links > div"),
    credit: foot.querySelector(".ft-credit"),
  };
  for (const [name, el] of Object.entries(edgeEls)) {
    if (!el) {
      problems.push({ check: "left-edge", detail: `${name} missing` });
      continue;
    }
    const d = Math.abs(leftOf(el) - refLeft);
    if (d > 4) problems.push({ check: "left-edge", detail: `${name} off by ${d.toFixed(1)}px` });
  }

  // (4) siblings never intersect.
  const walk = (parent) => {
    const kids = [...parent.children].filter((k) => {
      const r = k.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i].getBoundingClientRect();
        const b = kids[j].getBoundingClientRect();
        const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ix > 1 && iy > 1)
          problems.push({ check: "siblings-intersect", detail: `${kids[i].className} <> ${kids[j].className}` });
      }
    }
    for (const k of kids) walk(k);
  };
  walk(foot);

  // (5) font floor + contrast for every text/background pair in the footer.
  // Decorative aria-hidden glyphs (wordmark letters) are skipped.
  const lum = (rgb) => {
    const m = rgb.match(/[\d.]+/g).map(Number);
    const [r, g, b] = m.slice(0, 3).map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const opaqueBg = (el) => {
    let n = el;
    while (n && n !== document.documentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      const m = bg.match(/[\d.]+/g)?.map(Number) ?? [];
      if (m.length >= 4 && m[3] < 1) {
        n = n.parentElement;
        continue;
      }
      if (m.length >= 3) return bg;
      n = n.parentElement;
    }
    return "rgb(255, 255, 255)";
  };
  for (const el of foot.querySelectorAll("*")) {
    if (el.closest('[aria-hidden="true"]')) continue;
    if (el.children.length > 0) continue;
    const text = (el.textContent ?? "").trim();
    if (!text) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") continue;
    const size = parseFloat(s.fontSize);
    if (size < 14) {
      problems.push({ check: "font-too-small", detail: `${el.tagName.toLowerCase()} is ${size}px — "${text.slice(0, 28)}"` });
      continue;
    }
    const fgL = lum(s.color);
    const bgL = lum(opaqueBg(el));
    const ratio = (Math.max(fgL, bgL) + 0.05) / (Math.min(fgL, bgL) + 0.05);
    const min = size >= 24 ? 3 : 4.5;
    if (ratio < min) {
      problems.push({ check: "contrast", detail: `"${text.slice(0, 24)}" ${ratio.toFixed(2)}:1 < ${min}:1` });
    }
  }

  // (7) page-level horizontal overflow.
  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth) {
    problems.push({ check: "horizontal-overflow", detail: `${de.scrollWidth - de.clientWidth}px past viewport` });
  }

  return { problems };
};

for (const width of WIDTHS) {
  const page = await browser.newPage({
    viewport: { width, height: width === 375 ? 812 : 900 },
    deviceScaleFactor: 1,
  });
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 120)));
  await page.goto(URL, { waitUntil: "networkidle", timeout: 60000 });
  await page.evaluate(() => document.querySelector("footer.ft")?.scrollIntoView({ block: "end" }));
  await page.waitForTimeout(1200);

  const shot = `screenshots/footer-${width}.png`;
  await page.locator("footer.ft").screenshot({ path: shot });
  console.log(`\n${width}px  screenshot -> ${shot}`);

  const { problems } = await page.evaluate(AUDIT);
  for (const p of problems) fail(width, `${p.check}: ${p.detail}`);
  if (!problems.length) pass(width, "audit clean");

  // (6) touch targets >= 36px at 375 (user override: tighter nav spacing
  // replaced the earlier 44px rule for footer nav links).
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll("footer.ft .ft-list a")) {
      const r = el.getBoundingClientRect();
      if (r.height < 36) out.push(`${el.textContent.trim().slice(0, 20)}=${Math.round(r.height)}px`);
    }
    return out;
  });
  if (width === 375) {
    if (small.length) fail(width, `touch-target: ${small.join("; ")}`);
    else pass(width, "all footer nav links >= 36px tall");
  }

  // (8) visible focus ring: 3px yellow outline + 2px offset + outer ring.
  // The button shadow transitions over 100ms, so read the settled state.
  const focusFails = await page.evaluate(async () => {
    const bad = [];
    for (const el of document.querySelectorAll("footer.ft a, footer.ft button")) {
      el.focus();
      await new Promise((r) => setTimeout(r, 180));
      const s = getComputedStyle(el);
      const okOutline =
        s.outlineStyle === "solid" &&
        parseFloat(s.outlineWidth) >= 3 &&
        parseFloat(s.outlineOffset) >= 2;
      const shadow = s.boxShadow || "";
      const okRing = /255/.test(shadow) || /18,\s*19,\s*58/.test(shadow);
      if (!okOutline || !okRing) {
        bad.push(`${el.textContent.trim().slice(0, 18)} outline=${s.outlineWidth}/${s.outlineStyle}/off${s.outlineOffset} shadow=${shadow.slice(0, 44)}`);
      }
      el.blur();
    }
    return bad;
  });
  if (focusFails.length) fail(width, `focus-ring: ${focusFails.slice(0, 3).join(" | ")}`);
  else pass(width, "focus ring visible on all footer interactives");

  if (errs.length) fail(width, `page errors: ${errs.slice(0, 2).join(" | ")}`);
  await page.close();
}

await browser.close();
console.log(failures === 0 ? `\nALL FOOTER CHECKS PASSED at ${WIDTHS.join("/")}` : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
