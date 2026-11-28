import { describe, expect, test } from "bun:test";
import type { Prisma } from "@/generated/prisma/client";
import { projectHasZine } from "./zine";

function txWith(project: { zineUrl: string | null } | null) {
  return { project: { findUnique: async () => project } } as unknown as Prisma.TransactionClient;
}

describe("projectHasZine", () => {
  test("is true only for a project with a zine url", async () => {
    expect(await projectHasZine(txWith({ zineUrl: "https://example.test/z.pdf" }), "p1")).toBe(true);
    expect(await projectHasZine(txWith({ zineUrl: null }), "p1")).toBe(false);
    expect(await projectHasZine(txWith({ zineUrl: " " }), "p1")).toBe(false);
    expect(await projectHasZine(txWith(null), "p1")).toBe(false);
    expect(await projectHasZine(txWith({ zineUrl: "https://example.test/z.pdf" }), null)).toBe(false);
  });
});
