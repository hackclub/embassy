import { describe, expect, test } from "bun:test";
import type { Prisma } from "@/generated/prisma/client";
import { isUploadedZineUrl, projectHasZine } from "./zine";

const base = "https://cdn.example.test";
const fileName = "0123456789abcdef0123456789abcdef.webp";
const uploaded = `${base}/zines/owner1/${fileName}`;

function transactionWith(project: { zineUrl: string | null; userId: string } | null) {
  return { project: { findUnique: async () => project } } as unknown as Prisma.TransactionClient;
}

describe("isUploadedZineUrl", () => {
  test("accepts only zine uploads in the exact upload shape", () => {
    expect(isUploadedZineUrl(uploaded, null, base)).toBe(true);
    expect(isUploadedZineUrl(uploaded, null, `${base}/`)).toBe(true);
    expect(isUploadedZineUrl(`${base}/thumbnails/owner1/${fileName}`, null, base)).toBe(false);
    expect(isUploadedZineUrl(`${base}/zines/owner1/zine.pdf`, null, base)).toBe(false);
    expect(isUploadedZineUrl(`${base}/zines/owner1/x/${fileName}`, null, base)).toBe(false);
    expect(isUploadedZineUrl(`${uploaded}?x=1`, null, base)).toBe(false);
    expect(isUploadedZineUrl(`https://example.test/zines/owner1/${fileName}`, null, base)).toBe(false);
    expect(isUploadedZineUrl(`${base}.evil.test/zines/owner1/${fileName}`, null, base)).toBe(false);
    expect(isUploadedZineUrl(uploaded, null, null)).toBe(false);
    expect(isUploadedZineUrl(" ", null, base)).toBe(false);
  });

  test("rejects someone else's upload when the owner is known", () => {
    expect(isUploadedZineUrl(uploaded, "owner1", base)).toBe(true);
    expect(isUploadedZineUrl(uploaded, "someoneElse", base)).toBe(false);
  });
});

describe("projectHasZine", () => {
  test("is true only for the owner's own uploaded zine", async () => {
    expect(await projectHasZine(transactionWith({ zineUrl: uploaded, userId: "owner1" }), "p1", base)).toBe(true);
    expect(await projectHasZine(transactionWith({ zineUrl: uploaded, userId: "owner2" }), "p1", base)).toBe(false);
    expect(await projectHasZine(transactionWith({ zineUrl: "https://example.test/z.pdf", userId: "owner1" }), "p1", base)).toBe(false);
    expect(await projectHasZine(transactionWith({ zineUrl: null, userId: "owner1" }), "p1", base)).toBe(false);
    expect(await projectHasZine(transactionWith(null), "p1", base)).toBe(false);
    expect(await projectHasZine(transactionWith({ zineUrl: uploaded, userId: "owner1" }), null, base)).toBe(false);
  });
});
