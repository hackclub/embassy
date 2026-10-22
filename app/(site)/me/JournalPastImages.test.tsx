import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import JournalPastImages from "./JournalPastImages";

describe("JournalPastImages", () => {
  test("renders markdown images as linked thumbnails", () => {
    const html = renderToStaticMarkup(
      <JournalPastImages content="![screenshot](https://cdn.test/a.png)" />,
    );

    expect(html).toContain('class="jrnl-past-images"');
    expect(html).toContain('href="https://cdn.test/a.png"');
    expect(html).toContain('src="https://cdn.test/a.png"');
    expect(html).toContain('alt="screenshot"');
  });

  test("renders legacy attachment URLs", () => {
    const html = renderToStaticMarkup(
      <JournalPastImages
        content=""
        imageUrls={["/api/images/journals/u/b.png"]}
      />,
    );

    expect(html).toContain('src="/api/images/journals/u/b.png"');
  });

  test("renders nothing when the entry has no images", () => {
    expect(renderToStaticMarkup(<JournalPastImages content="text only" />)).toBe(
      "",
    );
  });
});
