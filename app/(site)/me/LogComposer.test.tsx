import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import LogComposer from "./LogComposer";

describe("LogComposer", () => {
  test("always submits journal content, including from the preview tab", () => {
    const html = renderToStaticMarkup(<LogComposer />);

    expect(html).toContain('type="hidden" name="content" value=""');
    expect(html).not.toMatch(/<textarea[^>]*name="content"/);
  });
});
