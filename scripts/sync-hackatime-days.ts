import { syncHackatimeDays } from "../lib/hackatime-days";
import { YSWS_START_DATE } from "../lib/constants";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";

const sinceArg = process.argv.find((arg) => arg.startsWith("--since="));
const concurrencyArg = process.argv.find((arg) => arg.startsWith("--concurrency="));
const since = sinceArg?.slice("--since=".length) || YSWS_START_DATE;
const concurrency = Number(concurrencyArg?.slice("--concurrency=".length)) || 4;
const refreshAllDays = process.argv.includes("--force");

const result = await syncHackatimeDays({ since, concurrency, refreshAllDays });

console.log(
  `hackatime days: ${result.users} linked users, ${result.fetched} days refreshed, ` +
    `${result.failed} users failed, ${result.skipped} without a token (since ${since})`,
);

if (result.users > 0 && result.fetched === 0 && result.failed > 0) {
  process.exitCode = 1;
}

await prisma.$disconnect();
redis.disconnect();
process.exit(process.exitCode || 0);
