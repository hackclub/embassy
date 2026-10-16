import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SubmitError } from "./SubmitError";

describe("SubmitError", () => {
  it("renders the error visibly as an alert", () => {
    const html = renderToStaticMarkup(
      <SubmitError error="apex.fallout isn't on your Hackatime account." />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("apex.fallout");
  });

  it("offers a one-click fix only for a missing Hackatime name", () => {
    const missing = renderToStaticMarkup(
      <SubmitError
        error="apex.fallout isn't on your Hackatime account."
        code="hackatime-missing"
        onFixHackatime={() => {}}
      />,
    );
    expect(missing).toContain("Fix Hackatime link");

    const other = renderToStaticMarkup(
      <SubmitError error="Too many attempts. Try again later." />,
    );
    expect(other).not.toContain("Fix Hackatime link");
  });
});
