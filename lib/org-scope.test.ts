import { describe, expect, test } from "bun:test";

import { orgScopeWhere } from "./org";

describe("orgScopeWhere", () => {
  test("a null scope imposes no restriction", () => {
    expect(orgScopeWhere(null)).toEqual({});
  });

  test("a null scope on a joined column still imposes nothing", () => {
    expect(orgScopeWhere(null, "po.orgId")).toEqual({});
  });

  test("an org list restricts the query to those orgs", () => {
    expect(orgScopeWhere(["org_a", "org_b"])).toEqual({
      orgId: { in: ["org_a", "org_b"] },
    });
  });

  test("the column name is applied, so a joined query can scope its own table", () => {
    expect(orgScopeWhere(["org_a"], "po.orgId")).toEqual({
      "po.orgId": { in: ["org_a"] },
    });
  });

  test("an empty list matches nothing rather than everything", () => {
    expect(orgScopeWhere([])).toEqual({ orgId: { in: [] } });
    expect(orgScopeWhere([])).not.toEqual({});
  });

  test("the restriction composes with an id filter instead of replacing it", () => {
    const where: Record<string, unknown> = {
      id: "order_1",
      ...orgScopeWhere(["org_a"]),
    };
    expect(where).toEqual({ id: "order_1", orgId: { in: ["org_a"] } });
  });

  test("a null scope composed with an id leaves the id intact", () => {
    const where: Record<string, unknown> = { id: "order_1", ...orgScopeWhere(null) };
    expect(where).toEqual({ id: "order_1" });
  });
});
