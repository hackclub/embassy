import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import LandingLightTheme from "./LandingLightTheme";

describe("LandingLightTheme", () => {
  test("it renders nothing visible", () => {
    expect(renderToStaticMarkup(<LandingLightTheme />)).toBe("");
  });
});
