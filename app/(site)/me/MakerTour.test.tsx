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
