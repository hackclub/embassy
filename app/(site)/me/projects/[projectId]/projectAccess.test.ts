import { describe, expect, test } from "bun:test";
import { decideProjectAccess } from "./projectAccess";

const project = { ownerId: "owner", memberIds: ["owner", "member"] };

describe("decideProjectAccess", () => {
  test("owner and members get full access", () => {
    for (const viewerId of ["owner", "member"]) {
      expect(
        decideProjectAccess({
          viewerId,
          viewerRole: "PARTICIPANT",
          ...project,
        }),
      ).toBe("maker");
    }
  });

  test("a superadmin who is not on the project is read only", () => {
    expect(
      decideProjectAccess({
        viewerId: "root",
        viewerRole: "SUPERADMIN",
        ...project,
      }),
    ).toBe("readOnly");
  });

  test("a superadmin who is a member keeps full access", () => {
    expect(
      decideProjectAccess({
        viewerId: "member",
        viewerRole: "SUPERADMIN",
        ...project,
      }),
    ).toBe("maker");
  });

  test("anyone below superadmin gets nothing", () => {
    for (const viewerRole of ["PARTICIPANT", "ORGANIZER", "ADMIN"] as const) {
      expect(
        decideProjectAccess({ viewerId: "other", viewerRole, ...project }),
      ).toBeNull();
    }
  });
});
