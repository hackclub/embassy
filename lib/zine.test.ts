import { describe, expect, test } from "bun:test";
import type { Prisma } from "@/generated/prisma/client";
import { isUploadedZineUrl, projectHasZine } from "./zine";

const base = "https://cdn.example.test";
const uploaded = `${base}/zines/user1/abc.webp`;

function transactionWith(project: { zineUrl: string | null } | null) {
  return { project: { findUnique: async () => project } } as unknown as Prisma.TransactionClient;
}

describe("isUploadedZineUrl", () => {
  test("accepts only our own zine uploads", () => {
    expect(isUploadedZineUrl(uploaded, base)).toBe(true);
    expect(isUploadedZineUrl(uploaded, `${base}/`)).toBe(true);
    expect(isUploadedZineUrl(`${base}/thumbnails/user1/abc.webp`, base)).toBe(false);
    expect(isUploadedZineUrl("https://example.test/zines/z.pdf", base)).toBe(false);
    expect(isUploadedZineUrl(`${base}.evil.test/zines/a.webp`, base)).toBe(false);
    expect(isUploadedZineUrl(uploaded, null)).toBe(false);
    expect(isUploadedZineUrl(" ", base)).toBe(false);
  });
});

describe("projectHasZine", () => {
  test("is true only for a project with an uploaded zine", async () => {
    expect(await projectHasZine(transactionWith({ zineUrl: uploaded }), "p1", base)).toBe(true);
    expect(await projectHasZine(transactionWith({ zineUrl: "https://example.test/z.pdf" }), "p1", base)).toBe(false);
    expect(await projectHasZine(transactionWith({ zineUrl: null }), "p1", base)).toBe(false);
    expect(await projectHasZine(transactionWith(null), "p1", base)).toBe(false);
    expect(await projectHasZine(transactionWith({ zineUrl: uploaded }), null, base)).toBe(false);
  });
});
