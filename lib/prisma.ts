import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { nodePostgresConnectionString } from "@/lib/pg-url";
import { createLogger } from "@/lib/logger";
import { isRetryableOperation, withDbRetry } from "@/lib/db-retry";

const isProduction = process.env.NODE_ENV === "production";

const logger = createLogger({ component: "prisma" });

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaClass?: typeof PrismaClient;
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
    connectionTimeoutMillis: 10000,
    // keepalive stops proxies in front of postgres from reaping an idle socket,
    // which otherwise comes back as "Connection terminated unexpectedly".
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    statement_timeout: 15_000,
    query_timeout: 20_000,
    lock_timeout: 10_000,
  });

// pg reports a broken idle client on the pool, not on a query. without a
// listener that is an unhandled 'error' event and takes the process down.
if (!globalForPrisma.pool) {
  pool.on("error", (error) => {
    logger.warn({ err: error }, "idle postgres client errored");
  });
}

if (!isProduction) globalForPrisma.pool = pool;

const adapter = new PrismaPg(pool);

function createPrismaClient() {
  const base = new PrismaClient({
    adapter,
    log: isProduction ? ["error", "warn"] : ["query", "error", "warn"],
  });
  // the extension changes no result shape, so keep the plain PrismaClient type
  // rather than leaking DynamicClientExtensionThis into TransactionClient helpers.
  return base.$extends({
    query: {
      async $allOperations({ operation, args, query }) {
        if (!isRetryableOperation(operation)) return query(args);
        return withDbRetry(() => query(args));
      },
    },
  }) as unknown as PrismaClient;
}

// a regenerated client is a new class, so a kept one would not know the new tables
const keptPrisma =
  globalForPrisma.prismaClass === PrismaClient ? globalForPrisma.prisma : undefined;

export const prisma = keptPrisma ?? createPrismaClient();

if (!isProduction) {
  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaClass = PrismaClient;
}
