import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ADMIN_ROOT = join(import.meta.dir, "..", "app", "(admin)");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (entry === "page.tsx") out.push(full);
  }
  return out;
}

const PAGES = walk(ADMIN_ROOT).map((path) => ({
  path,
  route: "/" + path.slice(ADMIN_ROOT.length + 1).replace(/\/page\.tsx$/, ""),
  source: readFileSync(path, "utf8"),
}));

function guardOf(source: string): string | null {
  if (/requireSuperadminPage\(/.test(source)) return "SUPERADMIN";
  if (/requireAdminPage\(/.test(source)) return "ADMIN";
  return null;
}

describe("admin page guards", () => {
  test("the walk found the admin pages", () => {
    expect(PAGES.length).toBeGreaterThanOrEqual(20);
    expect(PAGES.map((p) => p.route)).toContain("/admin/orders");
  });

  for (const page of PAGES) {
    test(`${page.route} calls a role guard`, () => {
      expect(
        /from ["']@\/lib\/guards["']/.test(page.source),
        `${page.path} does not import @/lib/guards`,
      ).toBe(true);
      expect(
        guardOf(page.source),
        `${page.path} calls neither requireAdminPage nor requireSuperadminPage`,
      ).not.toBeNull();
    });
  }

  test("role management and the audit log are SUPERADMIN only", () => {
    const byRoute = new Map(PAGES.map((p) => [p.route, guardOf(p.source)]));
    expect(byRoute.get("/admin/roles")).toBe("SUPERADMIN");
    expect(byRoute.get("/admin/activity")).toBe("SUPERADMIN");
  });

  test("SUPERADMIN gates are deliberate and do not creep", () => {
    const superadminPages = PAGES.filter((p) => guardOf(p.source) === "SUPERADMIN");
    expect(superadminPages.map((p) => p.route).sort()).toEqual([
      "/admin/activity",
      "/admin/roles",
      // Mass sign-out revokes other users' sessions: SUPERADMIN by design.
      "/admin/sessions",
    ]);
  });

  test("the guard runs before the first query in the page body", () => {
    for (const page of PAGES) {
      const guardAt = page.source.search(/require(Admin|Superadmin)Page\(/);
      const firstQuery = page.source.search(/prisma\.[a-zA-Z]+\./);
      if (firstQuery === -1) continue;
      expect(
        guardAt !== -1 && guardAt < firstQuery,
        `${page.path} queries prisma at offset ${firstQuery} but guards at ${guardAt}`,
      ).toBe(true);
    }
  });
});

const UNSCOPED_ORDER_READS: string[] = [];

describe("admin order read scoping", () => {
  const orderPages = PAGES.filter((p) => p.source.includes("passportOrder."));

  test("the order-reading pages were found", () => {
    expect(orderPages.map((p) => p.route).sort()).toEqual([
      "/admin",
      "/admin/batches",
      "/admin/orders",
      "/admin/orders/[id]",
      "/admin/orders/[id]/edit",
      "/admin/orders/[id]/state",
    ]);
  });

  test("every order read is org-scoped, or is a named known gap", () => {
    const unscoped = orderPages
      .filter((p) => !/orgScopeWhere|orgScopeFor/.test(p.source))
      .map((p) => p.route)
      .sort();
    expect(unscoped).toEqual([...UNSCOPED_ORDER_READS].sort());
  });

  test("the order list and the order detail are scoped", () => {
    for (const route of ["/admin/orders", "/admin/orders/[id]"]) {
      const page = orderPages.find((p) => p.route === route);
      expect(page, `${route} does not read orders at all`).toBeDefined();
      expect(/orgScopeWhere/.test(page!.source), `${route} is not org-scoped`).toBe(true);
    }
  });

  test("no order read outside the known gaps uses a bare findUnique", () => {
    for (const page of PAGES) {
      if (UNSCOPED_ORDER_READS.includes(page.route)) continue;
      expect(
        /passportOrder\.findUnique\(/.test(page.source),
        `${page.path} uses passportOrder.findUnique, which cannot be org-scoped`,
      ).toBe(false);
    }
  });

  test("no known gaps remain, and the list is not silently repopulated", () => {
    // This list started with three routes: /admin, /admin/orders/[id]/edit and
    // /admin/orders/[id]/state. All three are scoped now, so the list is empty.
    // It stays as a named list rather than being deleted, because if a fourth
    // unscoped read appears the test above fails and adding it here is a
    // deliberate decision to accept a leak, which is the point.
    for (const route of UNSCOPED_ORDER_READS) {
      const page = orderPages.find((p) => p.route === route);
      expect(page, `${route} no longer reads orders, delete it from the list`).toBeDefined();
      expect(/orgScopeWhere|orgScopeFor/.test(page!.source)).toBe(false);
    }
  });

  test("every order-reading page scopes its read, with no exemptions", () => {
    expect(UNSCOPED_ORDER_READS).toEqual([]);
    for (const page of orderPages) {
      expect(
        /orgScopeWhere|orgScopeFor/.test(page.source),
        `${page.route} reads orders without scoping them to the actor's org`,
      ).toBe(true);
    }
  });
});

describe("admin PII selection", () => {
  const pagesSelectingRecipientName = PAGES.filter((p) =>
    /recipientName/.test(p.source),
  );

  test("recipientName is gated on the PII tier wherever it is selected", () => {
    expect(pagesSelectingRecipientName.length).toBeGreaterThanOrEqual(4);
    for (const page of pagesSelectingRecipientName) {
      expect(
        /hasPIIAccess\(/.test(page.source),
        `${page.path} selects recipientName without consulting hasPIIAccess`,
      ).toBe(true);
    }
  });

  test("the gate is a select, not a paint-time mask", () => {
    for (const page of pagesSelectingRecipientName) {
      const selectsNameTrue = /recipientName:\s*true/.test(page.source);
      if (!selectsNameTrue) continue;
      expect(
        /canViewPII\s*\?\s*\{\s*recipientName:\s*true\s*\}\s*:\s*\{\s*recipientName:\s*false\s*\}/.test(
          page.source,
        ),
        `${page.path} can select recipientName without the PII tier`,
      ).toBe(true);
    }
  });
});