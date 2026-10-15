import { describe, expect, test, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("driver.js", () => ({
  driver: () => ({ drive() {}, destroy() {}, moveNext() {}, movePrevious() {} }),
}));

const { default: MakerTour } = await import("./MakerTour");

describe("MakerTour", () => {
  test("it always offers a manual start", () => {
    const html = renderToStaticMarkup(<MakerTour projectCount={0} journalCount={0} autoStart />);
    expect(html).toContain("Take the tour");
  });
});
