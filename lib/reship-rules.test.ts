import { describe, expect, it } from "bun:test";
import { shipperHackatimeProjects } from "@/lib/membership";
import type { Prisma } from "@/generated/prisma/client";
import { actionFor } from "../app/(site)/me/noticeModel";

describe("reship rules", () => {
  it("offers the edit action for any rejection, including a final ari rejection", () => {
    expect(actionFor("REJECTED")).toBe("edit");
    expect(actionFor("ACCEPTED")).toBe("none");
  });
});

function fakeDb(claims: string[], isOwner: boolean) {
  return {
    projectHackatimeClaim: {
      findMany: async () => claims.map((name) => ({ name })),
    },
    projectMember: { count: async () => (isOwner ? 1 : 0) },
  } as unknown as Prisma.TransactionClient;
}

describe("shipperHackatimeProjects", () => {
  const project = { id: "p1", hackatimeProjects: ["owner-proj"] };

  it("uses the shipper's own claims", async () => {
    const names = await shipperHackatimeProjects(fakeDb(["b", "a", "a"], false), project, "u2");
    expect(names).toEqual(["a", "b"]);
  });

  it("falls back to the project list for an owner with no claims", async () => {
    expect(await shipperHackatimeProjects(fakeDb([], true), project, "u1")).toEqual([
      "owner-proj",
    ]);
  });

  it("gives a collaborator with no claims nothing, not the owner's list", async () => {
    expect(await shipperHackatimeProjects(fakeDb([], false), project, "u2")).toEqual([]);
  });
});
