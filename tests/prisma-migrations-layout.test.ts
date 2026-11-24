import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const migrationsRoot = join(import.meta.dir, "..", "prisma", "migrations");
const ignoredEntries = new Set(["migration_lock.toml", ".DS_Store"]);

function hasNonEmptyMigrationSql(directoryName: string): boolean {
  const migrationPath = join(migrationsRoot, directoryName, "migration.sql");
  const stats = statSync(migrationPath, { throwIfNoEntry: false });
  if (!stats?.isFile()) return false;
  return readFileSync(migrationPath, "utf8").trim().length > 0;
}

// prisma migrate deploy only applies <name>/migration.sql and silently skips
// anything else, which left production without columns the client selects
test("every migration is a directory holding a non-empty migration.sql", () => {
  const misplaced = readdirSync(migrationsRoot, { withFileTypes: true })
    .filter((entry) => !ignoredEntries.has(entry.name))
    .filter((entry) => !entry.isDirectory() || !hasNonEmptyMigrationSql(entry.name))
    .map((entry) => entry.name);
  expect(misplaced).toEqual([]);
});
