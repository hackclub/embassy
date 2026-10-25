import { describe, expect, test } from "bun:test";
import { nodePostgresConnectionString } from "./pg-url";

describe("nodePostgresConnectionString", () => {
  test("keeps URLs without system cert params untouched", () => {
    const url = "postgresql://u:p@db.example.com:5432/db?sslmode=require&schema=public";
    expect(nodePostgresConnectionString(url)).toBe(url);
  });

  test("drops sslcert, sslkey and sslrootcert params set to system", () => {
    expect(
      nodePostgresConnectionString(
        "postgresql://u:p@db.example.com:5432/db?sslmode=require&sslrootcert=system&sslcert=system&sslkey=system",
      ),
    ).toBe("postgresql://u:p@db.example.com:5432/db?sslmode=require");
  });

  test("keeps real certificate file paths", () => {
    expect(
      nodePostgresConnectionString(
        "postgresql://u:p@db.example.com:5432/db?sslmode=require&sslrootcert=/etc/ssl/ca.pem",
      ),
    ).toBe("postgresql://u:p@db.example.com:5432/db?sslmode=require&sslrootcert=/etc/ssl/ca.pem");
  });

  test("returns unparseable input unchanged", () => {
    expect(nodePostgresConnectionString("not a url at all")).toBe("not a url at all");
  });
});