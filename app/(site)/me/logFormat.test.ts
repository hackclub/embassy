import { describe, expect, test } from "bun:test";

import { journalImages, previewLog } from "./logFormat";

describe("journal images", () => {
  test("finds markdown images and keeps their alt text", () => {
    expect(
      journalImages("Build photo ![screenshot](https://cdn.test/a.png)"),
    ).toEqual([{ url: "https://cdn.test/a.png", alt: "screenshot" }]);
  });

  test("includes legacy attachment URLs and dedupes them", () => {
    expect(
      journalImages("![shot](https://cdn.test/a.png)", [
        "https://cdn.test/a.png",
        "/api/images/journals/u/b.png",
      ]),
    ).toEqual([
      { url: "https://cdn.test/a.png", alt: "shot" },
      { url: "/api/images/journals/u/b.png", alt: "Journal image" },
    ]);
  });

  test("ignores unsafe image URLs", () => {
    expect(
      journalImages(
        "![x](javascript:alert(1)) ![y](data:image/png;base64,abc)",
      ),
    ).toEqual([]);
  });
});

describe("journal previews", () => {
  test("drop image markdown so the preview shows only prose", () => {
    expect(
      previewLog("Shipped the case\n![photo](https://cdn.test/a.png)\nFixed two bugs", 20),
    ).toEqual({ text: "Shipped the case Fixed two bugs", truncated: false });
  });
});
