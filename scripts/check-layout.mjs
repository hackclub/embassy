/**
 * Layout verification for the Embassy landing page.
 *
 * Runs a headless browser over the page at three widths, saves full-page
 * screenshots, and asserts the invariants that are invisible in a screenshot:
 * no horizontal overflow, nothing clipped inside its own box, sibling cards in
 * a row sharing a top edge and a height, and no text under the 14px floor.
 *
 * Elements opt in with attributes, so this only checks what a step built:
 *   [data-check]        a card/tile/row: its own content must fit inside it
 *   [data-check-group]  a container whose children are siblings to compare
 *
 * Usage:  node scripts/check-layout.mjs [--step=1] [--url=http://127.0.0.1:3000/]
 */
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);

const STEP = String(args.step ?? "0");
const URL = String(args.url ?? "http://127.0.0.1:3000/");
const WIDTHS = [375, 768, 1440];
const SHOTS = "screenshots";

await mkdir(SHOTS, { recursive: true });

const browser = await chromium.launch();
let failures = 0;
const fail = (w, msg) => {
  failures++;
  console.log(`  FAIL [${w}] ${msg}`);
};
const pass = (w, msg) => console.log(`  PASS [${w}] ${msg}`);

/** Runs inside the page. Returns every failed check as a plain object. */
const AUDIT = () => {
  const problems = [];
  const label = (el) => {
    const cls = (el.getAttribute?.("class") ?? "").trim().split(/\s+/).slice(0, 2).join(".");
    return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}`;
  };
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  // (b) horizontal overflow
  const de = document.documentElement;
  const overflow = de.scrollWidth - de.clientWidth;
  if (overflow > 0) {
    // Name the widest offender so the failure is actionable.
    let worst = null;
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.right > de.clientWidth + 1 && (!worst || r.right > worst.right)) {
        worst = { right: r.right, sel: label(el) };
      }
    }
    problems.push({
      check: "horizontal-overflow",
      detail: `${overflow}px past the viewport; widest: ${worst?.sel ?? "?"} (right=${Math.round(worst?.right ?? 0)})`,
    });
  }

  // (c) [data-check]: content fits inside its own box.
  // Absolutely positioned descendants (tooltips, tags) are exempt: they are
  // allowed to overflow visually and never affect in-flow layout.
  const isAbs = (el) => {
    const p = getComputedStyle(el).position;
    return p === "absolute" || p === "fixed";
  };
  for (const el of document.querySelectorAll("[data-check]")) {
    if (!visible(el)) continue;
    const s = label(el);
    if (el.scrollHeight > el.clientHeight + 1) {
      problems.push({
        check: "clipped-content",
        detail: `${s} scrollHeight ${el.scrollHeight} > clientHeight ${el.clientHeight}`,
      });
    }
    // No in-flow child's box may stick out of the parent's, on any side.
    const p = el.getBoundingClientRect();
    for (const child of el.children) {
      if (!visible(child) || isAbs(child)) continue;
      const c = child.getBoundingClientRect();
      // 1px tolerance: sub-pixel layout is normal, not a bug.
      if (
        c.bottom > p.bottom + 1 ||
        c.top < p.top - 1 ||
        c.right > p.right + 1 ||
        c.left < p.left - 1
      ) {
        problems.push({
          check: "child-escapes-parent",
          detail: `${s} > ${label(child)} (child ${Math.round(c.left)},${Math.round(c.top)}..${Math.round(c.right)},${Math.round(c.bottom)} vs parent ${Math.round(p.left)},${Math.round(p.top)}..${Math.round(p.right)},${Math.round(p.bottom)})`,
        });
        break;
      }
    }
  }

  // (d) [data-check-group]: siblings share a top and a height, and never overlap
  for (const group of document.querySelectorAll("[data-check-group]")) {
    const g = label(group);
    const kids = [...group.children].filter(visible);
    if (kids.length < 2) continue;
    const boxes = kids.map((k) => ({ k, r: k.getBoundingClientRect() }));
    // Bucket by top edge (~1px) to find the rows.
    const rows = [];
    for (const b of boxes) {
      const row = rows.find((r) => Math.abs(r.top - b.r.top) <= 1);
      if (row) row.items.push(b);
      else rows.push({ top: b.r.top, items: [b] });
    }
    for (const row of rows) {
      if (row.items.length < 2) continue;
      const heights = row.items.map((i) => Math.round(i.r.height));
      const spread = Math.max(...heights) - Math.min(...heights);
      if (spread > 1) {
        problems.push({
          check: "uneven-row-height",
          detail: `${g} row at top=${Math.round(row.top)}: heights ${heights.join(",")} (spread ${spread}px)`,
        });
      }
      const tops = row.items.map((i) => Math.round(i.r.top));
      const topSpread = Math.max(...tops) - Math.min(...tops);
      if (topSpread > 1) {
        problems.push({
          check: "uneven-row-top",
          detail: `${g} row: tops ${tops.join(",")} (spread ${topSpread}px)`,
        });
      }
    }
    // Overlap check across the whole group.
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].r;
        const c = boxes[j].r;
        const overlapX = Math.min(a.right, c.right) - Math.max(a.left, c.left);
        const overlapY = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
        if (overlapX > 1 && overlapY > 1) {
          problems.push({
            check: "items-overlap",
            detail: `${g}: ${label(boxes[i].k)} intersects ${label(boxes[j].k)} by ${Math.round(overlapX)}x${Math.round(overlapY)}px`,
          });
        }
      }
    }
  }

  // (e) nothing visible below 14px (aria-hidden decoration excluded)
  for (const el of document.querySelectorAll(".rw-root *, .rw-foot *")) {
    if (!visible(el)) continue;
    if (el.closest('[aria-hidden="true"]')) continue;
    if (el.children.length > 0) continue; // leaf nodes only
    const text = (el.textContent ?? "").trim();
    if (!text) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    // The "?" glyph is explicitly allowed to be 12px.
    if (el.closest("[data-allow-small]")) continue;
    if (size < 14) {
      problems.push({
        check: "font-too-small",
        detail: `${label(el)} is ${size}px — "${text.slice(0, 32)}"`,
      });
    }
  }

  return {
    problems,
    checked: {
      dataCheck: document.querySelectorAll("[data-check]").length,
      groups: document.querySelectorAll("[data-check-group]").length,
    },
  };
};

for (const width of WIDTHS) {
  const page = await browser.newPage({
    viewport: { width, height: width === 375 ? 812 : 900 },
    deviceScaleFactor: 1,
  });
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push(String(e)));

  await page.goto(URL, { waitUntil: "networkidle", timeout: 60000 });
  // Let the scroll-reveal observer settle so hidden elements are not
  // measured mid-transition.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(900);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);

  const shot = `${SHOTS}/rework-${STEP}-${width}.png`;
  await page.screenshot({ path: shot, fullPage: true });
  console.log(`\n${width}px  screenshot -> ${shot}`);

  const { problems, checked } = await page.evaluate(AUDIT);

  // Rework-specific measurements: fitText widths, hero/passport separation,
  // shop record integrity, and contrast of the four critical pairs.
  const extra = await page.evaluate(() => {
    const out = { fit: [], contrast: [], shop: [], intersect: null };
    const lum = (rgb) => {
      const m = rgb.match(/[\d.]+/g).map(Number);
      const [r, g, b] = m.slice(0, 3).map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (fg, bg) => {
      const a = lum(fg);
      const b = lum(bg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    // (5) fitText: wordmark width within 1% of its container.
    for (const sel of [".rw-hero__word .rw-fit", ".rw-foot__word"]) {
      const el = document.querySelector(sel);
      if (!el) {
        out.fit.push({ sel, ok: false, detail: "missing" });
        continue;
      }
      const box = el.closest(".rw-container") ?? el.parentElement;
      const textW = el.scrollWidth;
      const contW = box.clientWidth;
      const diff = Math.abs(textW - contW) / contW;
      out.fit.push({ sel, ok: diff <= 0.01, detail: `text=${textW}px container=${contW}px diff=${(diff * 100).toFixed(2)}%` });
    }
    // (7) hero wordmark and passport must not intersect.
    const word = document.querySelector(".rw-hero__word");
    const art = document.querySelector(".rw-hero__art img");
    if (word && art) {
      const a = word.getBoundingClientRect();
      const b = art.getBoundingClientRect();
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      out.intersect = { ok: !(ix > 1 && iy > 1), detail: `overlap=${Math.max(0, Math.round(ix))}x${Math.max(0, Math.round(iy))}px` };
    }
    // (8) shop: every card's name/image/price from one record.
    for (const card of document.querySelectorAll(".rw-card")) {
      const name = card.querySelector(".rw-card__name")?.textContent?.trim() ?? "";
      const price = card.querySelector(".rw-card__price b")?.textContent?.trim() ?? "";
      const img = card.querySelector(".rw-card__media img");
      const hasImg = !!img;
      const initialsEl = card.querySelector(".rw-card__initials");
      // Next rewrites src to /_next/image?url=...: compare the url param.
      let renderedImg = "initials";
      if (hasImg) {
        try {
          renderedImg =
            new URL(img.currentSrc || img.src, location.href).searchParams.get("url") ??
            img.getAttribute("src");
        } catch {
          renderedImg = img.getAttribute("src");
        }
      }
      out.shop.push({
        name,
        img: renderedImg,
        credits: price,
        ok:
          card.dataset.name === name &&
          String(card.dataset.credits) === price &&
          (hasImg
            ? card.dataset.img === renderedImg
            : card.dataset.img === "initials" && !!initialsEl),
      });
    }
    // Opaque background: walk up past transparent layers to the section tone.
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
    // (6) contrast pairs: [fg selector, bg selector, min ratio, label].
    const pairs = [
      [".rw-marquee__run span", ".rw-marquee", 4.5, "navy-on-yellow marquee"],
      [".rw-hero__stat-num", ".rw-hero", 4.5, "yellow-on-navy stat"],
      [".rw-shop__foot", null, 4.5, "muted-on-paper footnote"],
      [".rw-card__price b", ".rw-card", 3.0, "navy-on-white price 32px"],
      [".rw-tag", null, 4.5, "white-on-navy tag"],
    ];
    for (const [fgSel, bgSel, min, label] of pairs) {
      const fg = document.querySelector(fgSel);
      if (!fg) {
        out.contrast.push({ label, ok: false, detail: "missing element" });
        continue;
      }
      const fgs = getComputedStyle(fg);
      const bg = bgSel ? document.querySelector(bgSel) : fg;
      const r = ratio(fgs.color, opaqueBg(bg));
      out.contrast.push({ label, ok: r >= min, detail: `${r.toFixed(2)}:1 (min ${min}:1)` });
    }
    return out;
  });

  for (const f of extra.fit) {
    if (f.ok) pass(width, `fitText ${f.sel}: ${f.detail}`);
    else fail(width, `fitText ${f.sel}: ${f.detail}`);
  }
  if (extra.intersect) {
    if (extra.intersect.ok) pass(width, `hero/passport disjoint: ${extra.intersect.detail}`);
    else fail(width, `hero/passport intersect: ${extra.intersect.detail}`);
  }
  if (extra.shop.length && width === 1440) {
    console.log(`  --- shop records (name -> image -> credits) ---`);
    for (const s of extra.shop) {
      console.log(`  ${s.ok ? "PASS" : "FAIL"} [1440] shop: "${s.name}" -> ${s.img} -> ${s.credits} CR`);
      if (!s.ok) failures++;
    }
  } else if (!extra.shop.length) {
    fail(width, "shop: no cards rendered");
  }
  for (const c of extra.contrast) {
    if (c.ok) pass(width, `contrast ${c.label}: ${c.detail}`);
    else fail(width, `contrast ${c.label}: ${c.detail}`);
  }

  if (!problems.length) {
    pass(width, `no layout problems (${checked.dataCheck} [data-check], ${checked.groups} group(s))`);
  }
  for (const p of problems) fail(width, `${p.check}: ${p.detail}`);

  if (consoleErrors.length) {
    fail(width, `page errors: ${consoleErrors.slice(0, 2).join(" | ")}`);
  }
  await page.close();
}

await browser.close();
console.log(
  failures === 0
    ? `\nALL CHECKS PASSED at ${WIDTHS.join("/")}`
    : `\n${failures} CHECK(S) FAILED`,
);
process.exit(failures === 0 ? 0 : 1);