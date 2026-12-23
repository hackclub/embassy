import { describe, expect, test } from "bun:test";
import type { Prisma } from "@/generated/prisma/client";
import { isUploadedZineUrl, projectHasZine } from "./zine";

const base = "https://cdn.example.test";
const fileName = "0123456789abcdef0123456789abcdef.webp";
const uploaded = `${base}/zines/owner1/${fileName}`;

function transactionWith(
  project: { zineUrl: string | null; userId: string; members?: { userId: string }[] } | null,
) {
  const found = project && { members: [], ...project };
  return { project: { findUnique: async () => found } } as unknown as Prisma.TransactionClient;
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
  const has = (project: Parameters<typeof transactionWith>[0], projectId: string | null = "p1") =>
    projectHasZine(transactionWith(project), projectId, base);

  test("counts uploads by the owner or a current member, nobody else", async () => {
    expect(await has({ zineUrl: uploaded, userId: "owner1" })).toBe(true);
    expect(await has({ zineUrl: uploaded, userId: "owner2", members: [{ userId: "owner1" }] })).toBe(true);
    expect(await has({ zineUrl: uploaded, userId: "owner2", members: [{ userId: "mate" }] })).toBe(false);
  });

  test("is false without our own upload or a project", async () => {
    expect(await has({ zineUrl: "https://example.test/z.pdf", userId: "owner1" })).toBe(false);
    expect(await has({ zineUrl: null, userId: "owner1" })).toBe(false);
    expect(await has(null)).toBe(false);
    expect(await has({ zineUrl: uploaded, userId: "owner1" }, null)).toBe(false);
  });
});
