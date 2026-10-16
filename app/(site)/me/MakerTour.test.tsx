import { describe, expect, test, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("driver.js", () => ({
  driver: () => ({ drive() {}, destroy() {}, moveNext() {}, movePrevious() {} }),
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push() {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/me",
  redirect() { throw new Error("unexpected redirect"); },
}));

const { default: MakerTour } = await import("./MakerTour");

describe("MakerTour", () => {
  test("it renders nothing visible and starts on its own", () => {
    const html = renderToStaticMarkup(
      <MakerTour projectCount={0} journalCount={0} firstProjectId={null} autoStart />,
    );
    expect(html).toBe("");
  });
});

describe("spotlightBars", () => {
  test("it frames the target with four bars", async () => {
    const { spotlightBars } = await import("./MakerTour");
    const [north, south, west, east] = spotlightBars(
      { top: 100, left: 50, width: 200, height: 40 },
      1000,
      800,
    );
    expect(north).toEqual({ left: 0, top: 0, width: 1000, height: 100 });
    expect(south).toEqual({ left: 0, top: 140, width: 1000, height: 660 });
    expect(west).toEqual({ left: 0, top: 100, width: 50, height: 40 });
    expect(east).toEqual({ left: 250, top: 100, width: 750, height: 40 });
  });
});
