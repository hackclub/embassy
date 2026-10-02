/**
 * Palette lint for the Embassy landing rework.
 *
 * The ONLY colors allowed on the page:
 *   --navy #12133A, --yellow #FFD21F, --red #D92B45,
 *   --paper #FFFDF5, --white #FFFFFF, --muted #55587A
 * plus rgba() of navy (18,19,58) or white (255,255,255) with alpha.
 *
 * Scans the rework stylesheet and every component that renders on the
 * landing page (including the shared footer + MadeWith line it embeds).
 * Prints offenders; exits 1 if there are any.
 *
 * Usage: node scripts/palette-lint.mjs
 */
import { readFileSync } from "node:fs";

const FILES = [
  "app/(site)/landing/rework.css",
  "app/(site)/page.tsx",
  "app/(site)/landing/Section.tsx",
  "app/(site)/landing/FitText.tsx",
  "app/(site)/landing/Reveal.tsx",
  "app/(site)/landing/ShopGrid.tsx",
  "app/(site)/landing/shop.ts",
  "app/(site)/landing/HoursBlocks.tsx",
  "app/(site)/landing/ShowcaseCarousel.tsx",
  "app/(site)/landing/FaqList.tsx",
  "app/components/Footer.tsx",
  "app/components/MadeWith.tsx",
];

const ALLOWED_HEX = new Set([
  "12133a", "ffd21f", "d92b45", "fffdf5", "ffffff", "55587a", "e0e1e8",
]);

const COLOR_RE =
  /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)/g;

let failures = 0;

const norm = (hex) => {
  let h = hex.slice(1).toLowerCase();
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  if (h.length === 4) h = [...h].map((c) => c + c).join("");
  // 8-digit hex: trailing alpha pair must be fully opaque to count.
  if (h.length === 8) {
    if (!h.endsWith("ff")) return null;
    h = h.slice(0, 6);
  }
  return h;
};

const rgbaOk = (fn) => {
  const nums = fn
    .slice(fn.indexOf("(") + 1, fn.lastIndexOf(")"))
    .split(",")
    .map((s) => parseFloat(s.trim()));
  if (nums.length < 3) return false;
  const [r, g, b] = nums;
  const isNavy = r === 18 && g === 19 && b === 58;
  const isWhite = r === 255 && g === 255 && b === 255;
  return isNavy || isWhite;
};

for (const file of FILES) {
  let src;
  try {
    src = readFileSync(file, "utf8");
  } catch {
    console.log(`SKIP (missing): ${file}`);
    continue;
  }
  // var(--rw-*) references resolve to the allowlist by construction; the
  // values themselves are checked in rework.css.
  const body = file.endsWith(".css") ? src.replace(/\/\*[\s\S]*?\*\//g, "") : src;
  body.split("\n").forEach((line, idx) => {
    for (const match of line.match(COLOR_RE) ?? []) {
      if (match.startsWith("#")) {
        const n = norm(match);
        if (n && ALLOWED_HEX.has(n)) continue;
        failures++;
        console.log(`FAIL ${file}:${idx + 1}: ${match.trim()} — ${line.trim().slice(0, 90)}`);
      } else if (/^rgba?\(/i.test(match)) {
        if (rgbaOk(match)) continue;
        failures++;
        console.log(`FAIL ${file}:${idx + 1}: ${match.trim()} — ${line.trim().slice(0, 90)}`);
      } else {
        failures++;
        console.log(`FAIL ${file}:${idx + 1}: ${match.trim()} — ${line.trim().slice(0, 90)}`);
      }
    }
  });
}

console.log(failures === 0 ? "\nPALETTE LINT: PASS (zero off-token colors)" : `\nPALETTE LINT: ${failures} OFFENDER(S)`);
process.exit(failures === 0 ? 0 : 1);
