import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { nodePostgresConnectionString } from "@/lib/pg-url";

const isProduction = process.env.NODE_ENV === "production";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  pool?: Pool;
};

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error(
    "DATABASE_URL is not set. Prisma cannot connect without it. " +
      "Add it to .env (see .env.example) and restart the dev server.",
  );
}

const pool =
  globalForPrisma.pool ??
  new Pool({
    connectionString: nodePostgresConnectionString(connectionString),
    max: isProduction ? 20 : 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15_000,
    query_timeout: 20_000,
    lock_timeout: 10_000,
  });

if (!isProduction) globalForPrisma.pool = pool;

const adapter = new PrismaPg(pool);

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
    log: isProduction ? ["error", "warn"] : ["query", "error", "warn"],
  });

if (!isProduction) globalForPrisma.prisma = prisma;
