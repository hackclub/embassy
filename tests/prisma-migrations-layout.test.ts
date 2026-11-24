import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const migrationsRoot = join(import.meta.dir, "..", "prisma", "migrations");

// prisma migrate deploy only applies <name>/migration.sql and silently skips
// anything else, which left production without columns the client selects
test("every migration is a directory holding migration.sql", () => {
  const misplaced = readdirSync(migrationsRoot, { withFileTypes: true })
    .filter((entry) => entry.name !== "migration_lock.toml")
    .filter(
      (entry) =>
        !entry.isDirectory() || !existsSync(join(migrationsRoot, entry.name, "migration.sql")),
    )
    .map((entry) => entry.name);
  expect(misplaced).toEqual([]);
});
