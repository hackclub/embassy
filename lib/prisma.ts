import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const isProduction = process.env.NODE_ENV === "production";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  pool?: Pool;
};

// The pool must be memoised alongside the client. Constructing it at module
// scope on every hot-reload handed each discarded PrismaClient a fresh pool
// that nothing ever `end()`ed, leaking PostgreSQL backends in dev until
// max_connections was hit.
const pool =
  globalForPrisma.pool ??
  new Pool({
    connectionString: process.env.DATABASE_URL!,
    max: isProduction ? 20 : 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    // Without a statement timeout, a wedged interactive transaction pins its
    // connection indefinitely. `fulfillOrders` alone can issue 100 statements
    // on one connection, so these are ceilings, not expected durations.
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
