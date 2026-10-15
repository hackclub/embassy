import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WelcomeSteps } from "./WelcomeSteps";

describe("WelcomeSteps", () => {
  test("it names all four steps with somewhere to go", () => {
    const html = renderToStaticMarkup(<WelcomeSteps />);
    for (const title of ["Make a project", "Link Hackatime and write build logs", "Ship it", "If it comes back"]) {
      expect(html).toContain(title);
    }
    expect(html).toContain('href="/me?ship=1"');
    expect(html).toContain('href="/me/journal"');
    expect(html).toContain('href="/me"');
  });

  test("it states that only journaled time counts", () => {
    const html = renderToStaticMarkup(<WelcomeSteps />);
    expect(html).toContain("Only journaled time counts toward review.");
  });
});
