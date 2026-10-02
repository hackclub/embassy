#!/usr/bin/env bun

/**
 * Fills the admin fulfillment queue with realistic orders so the page can be
 * exercised end to end: ageing pending orders, a mix of statuses, multi-unit
 * orders, and buyers that repeat.
 *
 * Re-running is safe. Every row this script writes is tagged with
 * SEED_MARKER in its note, and tagged rows are cleared first.
 *
 *   bun scripts/seed-fulfillment.ts
 *   bun scripts/seed-fulfillment.ts --reset   # also drop the test catalogue
 */

import { PrismaClient } from "../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const SEED_MARKER = "[seed:fulfillment]";
const RESET = process.argv.includes("--reset");

if (process.env.NODE_ENV === "production" && process.env.FORCE_SEED !== "1") {
  console.error(
    "Refusing to seed a production database (set FORCE_SEED=1 to override).",
  );
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

const DAY = 86_400_000;

const BUYERS = [
  { email: "maya@embassy.local", name: "Maya Okonkwo", credits: 400 },
  { email: "dev@embassy.local", name: "Dev Ramachandran", credits: 250 },
  { email: "sasha@embassy.local", name: "Sasha Petrov", credits: 180 },
  { email: "noor@embassy.local", name: "Noor Haddad", credits: 95 },
  { email: "kai@embassy.local", name: "Kai Lindqvist", credits: 520 },
];

const ITEMS = [
  { name: "Sticker Pack", category: "swag", price: 10, stock: -1 },
  { name: "Lanyard", category: "accessory", price: 15, stock: 50 },
  { name: "Hack Club ID Card", category: "id", price: 30, stock: 200 },
  { name: "Hack Club Passport", category: "passport", price: 50, stock: 100 },
  { name: "Enamel Pin — Ship", category: "swag", price: 20, stock: 12 },
  { name: "Soldering Iron", category: "tech", price: 120, stock: 4 },
];

/** Days-ago offset pairs [buyerIndex, itemIndex, quantity, daysAgo, status]. */
const ORDERS: [number, number, number, number, "PENDING" | "FULFILLED" | "CANCELLED"][] = [
  // A long tail of pending work so the queue reads like a real backlog.
  [0, 2, 1, 21, "PENDING"],
  [4, 5, 1, 17, "PENDING"],
  [2, 0, 4, 14, "PENDING"],
  [3, 1, 2, 11, "PENDING"],
  [1, 2, 1, 9, "PENDING"],
  [0, 4, 3, 8, "PENDING"],
  [4, 0, 2, 6, "PENDING"],
  [2, 1, 1, 5, "PENDING"],
  [3, 4, 1, 4, "PENDING"],
  [1, 0, 6, 3, "PENDING"],
  [0, 1, 2, 2, "PENDING"],
  [4, 3, 1, 2, "PENDING"],
  [2, 2, 1, 1, "PENDING"],
  [3, 0, 3, 1, "PENDING"],
  [1, 1, 1, 0, "PENDING"],

  // Recently handled, so the "fulfilled"/"cancelled" filters have rows.
  [4, 2, 1, 8, "FULFILLED"],
  [0, 0, 2, 7, "FULFILLED"],
  [2, 1, 1, 6, "FULFILLED"],
  [1, 3, 1, 4, "FULFILLED"],
  [3, 4, 2, 3, "FULFILLED"],
  [0, 2, 1, 2, "FULFILLED"],
  [4, 0, 8, 1, "FULFILLED"],

  [2, 4, 1, 12, "CANCELLED"],
  [1, 2, 1, 5, "CANCELLED"],
  [3, 1, 3, 2, "CANCELLED"],
];

async function main() {
  console.log("Seeding fulfillment queue...");

  // Clear previously seeded orders, unwinding exactly what the create pass did:
  // PENDING/FULFILLED rows still hold the buyer's credits and the item's stock,
  // while CANCELLED rows were already refunded and restocked (net zero).
  const tagged = await prisma.shopOrder.findMany({
    where: { note: { startsWith: SEED_MARKER } },
    select: {
      id: true,
      userId: true,
      itemId: true,
      quantity: true,
      creditsSpent: true,
      status: true,
    },
  });

  for (const order of tagged) {
    if (order.status === "CANCELLED") continue;
    await prisma.user.update({
      where: { id: order.userId },
      data: { creditsBalance: { increment: order.creditsSpent } },
    });
    const item = await prisma.shopItem.findUnique({
      where: { id: order.itemId },
      select: { stock: true },
    });
    if (item && item.stock !== null && item.stock >= 0) {
      await prisma.shopItem.update({
        where: { id: order.itemId },
        data: { stock: { increment: order.quantity } },
      });
    }
  }

  await prisma.creditTransaction.deleteMany({
    where: { shopOrder: { note: { startsWith: SEED_MARKER } } },
  });
  await prisma.shopOrder.deleteMany({ where: { note: { startsWith: SEED_MARKER } } });
  console.log(`Cleared ${tagged.length} previously seeded order(s).`);

  if (RESET) {
    await prisma.shopItem.deleteMany({ where: { category: { in: ["tech", "swag"] } } });
    await prisma.user.deleteMany({
      where: { email: { in: BUYERS.map((b) => b.email) } },
    });
    console.log("Reset test catalogue and buyers.");
  }

  const users = [];
  for (const buyer of BUYERS) {
    const user = await prisma.user.upsert({
      where: { email: buyer.email },
      update: { name: buyer.name },
      create: {
        email: buyer.email,
        name: buyer.name,
        role: "PARTICIPANT",
        emailVerified: new Date(),
        creditsBalance: buyer.credits,
      },
    });
    // Top up rather than reset: the delete pass above already returned prior
    // spends, so this only ever grants the intended opening balance.
    await prisma.user.update({
      where: { id: user.id },
      data: { creditsBalance: buyer.credits },
    });
    users.push(user);
  }

  const items = [];
  for (const item of ITEMS) {
    const existing = await prisma.shopItem.findFirst({
      where: { name: item.name },
      select: { id: true },
    });
    items.push(
      existing
        ? await prisma.shopItem.update({ where: { id: existing.id }, data: item })
        : await prisma.shopItem.create({ data: item }),
    );
  }

  let pending = 0;
  let fulfilled = 0;
  let cancelled = 0;

  for (const [buyerIndex, itemIndex, quantity, daysAgo, status] of ORDERS) {
    const user = users[buyerIndex];
    const item = items[itemIndex];
    if (!user || !item) continue;

    const creditsSpent = item.price * quantity;
    const createdAt = new Date(Date.now() - daysAgo * DAY);

    const order = await prisma.shopOrder.create({
      data: {
        userId: user.id,
        itemId: item.id,
        quantity,
        creditsSpent,
        status,
        note: `${SEED_MARKER} ${item.name} × ${quantity}`,
        createdAt,
        updatedAt: status === "PENDING" ? createdAt : new Date(createdAt.getTime() + DAY),
      },
    });

    // Mirror the ledger a real purchase writes, so cancelling one of these
    // through the admin panel refunds exactly like a live order.
    await prisma.creditTransaction.create({
      data: {
        userId: user.id,
        amount: -creditsSpent,
        type: "SPENT",
        shopOrderId: order.id,
        description: `Bought ${quantity} × ${item.name}`,
        createdAt,
      },
    });

    if (status === "CANCELLED") {
      await prisma.creditTransaction.create({
        data: {
          userId: user.id,
          amount: creditsSpent,
          type: "REFUNDED",
          shopOrderId: order.id,
          description: `Refund for cancelled order: ${item.name}`,
        },
      });
      await prisma.user.update({
        where: { id: user.id },
        data: { creditsBalance: { increment: creditsSpent } },
      });
      if (item.stock !== null && item.stock >= 0) {
        await prisma.shopItem.update({
          where: { id: item.id },
          data: { stock: { increment: quantity } },
        });
      }
      cancelled += 1;
    } else {
      await prisma.user.update({
        where: { id: user.id },
        data: { creditsBalance: { decrement: creditsSpent } },
      });
      if (item.stock !== null && item.stock >= 0) {
        await prisma.shopItem.update({
          where: { id: item.id },
          data: { stock: { decrement: quantity } },
        });
      }
      if (status === "PENDING") pending += 1;
      else fulfilled += 1;
    }
  }

  const outstanding = await prisma.shopOrder.aggregate({
    where: { status: "PENDING" },
    _sum: { creditsSpent: true },
  });

  console.log("\nFulfillment queue seeded:");
  console.log(`  ${pending} pending, ${fulfilled} fulfilled, ${cancelled} cancelled`);
  console.log(`  ${outstanding._sum.creditsSpent ?? 0} credits outstanding`);
  console.log(`  ${users.length} buyers, ${items.length} items`);
  console.log("\nOpen /admin/shop/fulfillment to work the queue.");
}

main()
  .catch((e) => {
    console.error("❌ Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
