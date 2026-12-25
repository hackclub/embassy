#!/usr/bin/env bun

import { prisma } from "../lib/prisma";
import {
  dayKeyUTC,
  STREAK_DAY_SECONDS as streakDaySeconds,
} from "../lib/daily-streak";
import { clearReviews, seedReviews } from "./seedShowcaseReviews";

const idPrefix = "dummy-showcase-";
const secondsPerDay = 24 * 60 * 60;
const imageOrigin = (process.env.AUTH_URL || "http://localhost:3000").replace(
  /\/+$/,
  "",
);

const databaseUrl = process.env.DATABASE_URL ?? "";
if (process.env.NODE_ENV === "production") {
  console.error("seed-showcase-dummy: NODE_ENV is production. Refusing.");
  process.exit(1);
}
if (!/(localhost|127\.0\.0\.1)/.test(databaseUrl)) {
  console.error(
    "seed-showcase-dummy: DATABASE_URL does not point at localhost. Refusing.",
  );
  process.exit(1);
}

const regionOverrides: Record<
  string,
  { region: string; price: number | null; hidden: boolean }[]
> = {
  "Yubikey 5C": [{ region: "in", price: 45, hidden: false }],
  "Hack Club flag": [{ region: "us", price: null, hidden: true }],
};

const shopItems = [
  {
    name: "Yubikey 5C",
    category: "tech",
    description: "A hardware security key for your accounts.",
    imageUrl: "/stuff/yubikey.webp",
    price: 60,
    stock: 20,
    isPinned: true,
  },
  {
    name: "Casio watch",
    category: "tech",
    description: "A classic digital watch that survives everything.",
    imageUrl: "/stuff/casio.webp",
    price: 35,
    stock: 40,
    isPinned: false,
  },
  {
    name: "Proton sticker pack",
    category: "swag",
    description: "A handful of laptop stickers.",
    imageUrl: "/stuff/Proton.jpg",
    price: 5,
    stock: null,
    isPinned: false,
  },
  {
    name: "Hack Club flag",
    category: "swag",
    description: "Hang it in your room or your hackspace.",
    imageUrl: "/hackClubFlag.png",
    price: 25,
    stock: 15,
    isPinned: false,
  },
  {
    name: "Passport holder",
    category: "accessory",
    description: "Keeps your embassy passport in one piece.",
    imageUrl: "/passport.webp",
    price: 15,
    stock: 50,
    isPinned: false,
  },
  {
    name: "Coral pin",
    category: "accessory",
    description: "An enamel pin for your bag.",
    imageUrl: "/coral.png",
    price: 8,
    stock: 100,
    isPinned: false,
  },
  {
    name: "Boarding pass print",
    category: "swag",
    description: "A framed print of the boarding pass design.",
    imageUrl: "/stuff/boarding_pass.png",
    price: 20,
    stock: 0,
    isPinned: false,
  },
  {
    name: "Mystery parcel",
    category: "accessory",
    description: "Something small and surprising, one per maker.",
    imageUrl: null,
    price: 12,
    stock: 30,
    maxPerUser: 1,
    isPinned: false,
  },
];

const makerNames = [
  "Ada Quill",
  "Bram Holt",
  "Cleo Marsh",
  "Dev Rao",
  "Elsie Vance",
  "Finn Okoro",
  "Gwen Tate",
  "Hugo Lind",
  "Iris Moon",
  "Jonas Pike",
  "Kira Bell",
  "Leo Sato",
];

// consecutive qualifying days ending today, per maker
const streakLengths = [24, 17, 17, 12, 9, 7, 6, 5, 4, 3, 2, 1];

const projectIdeas = [
  [
    "Nightbus",
    "A bus timetable that works when the signal does not.",
    "software",
  ],
  ["Tidewatch", "Tracks river levels from a phone in a wet field.", "software"],
  [
    "Pigeon Post",
    "Routes messages between two buildings with actual birds.",
    "hardware",
  ],
  ["Lantern", "A desk lamp that dims itself as the sun sets.", "hardware"],
  ["Quillnote", "Markdown notes that sync over a shared folder.", "software"],
  ["Cartograph", "Draws walking maps from your own gps traces.", "software"],
  ["Moth Trap", "A camera box that counts night insects.", "hardware"],
  ["Pocket Synth", "A tiny synthesiser with six buttons.", "hardware"],
  ["Rainlog", "A browser extension that logs how often it rains.", "software"],
  ["Kettle Bot", "Boils the kettle when your alarm goes off.", "hardware"],
  ["Stackwise", "Flashcards that adapt to what you forget.", "software"],
  ["Windmill", "A pixel art editor that runs in a terminal.", "software"],
] as const;

const thumbnails = [
  "hero_photo1.webp",
  "hero_photo3.webp",
  "hero_photo4.webp",
  "hero_photo10.webp",
  "hero_photo12.webp",
  "assemble.webp",
  "heidi.webp",
  "passport-page-1.webp",
];

const zineCovers = [
  "passport-page-1.webp",
  "passportPhoto.png",
  "embassy-passport.png",
  "passportDataPage.webp",
  "stuff/boarding_pass.png",
  "featured-find-a-job.png",
  "heidi-love.png",
];

function userId(index: number): string {
  return `${idPrefix}user-${String(index + 1).padStart(2, "0")}`;
}

const orderPlan = [
  { itemIndex: 0, quantity: 1, daysAgo: 1, status: "PENDING" },
  { itemIndex: 2, quantity: 3, daysAgo: 2, status: "PENDING" },
  { itemIndex: 1, quantity: 1, daysAgo: 4, status: "FULFILLED" },
  { itemIndex: 5, quantity: 1, daysAgo: 6, status: "CANCELLED" },
  { itemIndex: 3, quantity: 2, daysAgo: 9, status: "FULFILLED" },
] as const;

const fulfillmentNotes = [
  "shipped, tracking in your inbox",
  "handed over at the meetup",
  "sent with a few extra stickers",
];

async function seedOrders(now: Date): Promise<number> {
  // real local accounts get orders too so /me/orders has something to show
  const realUsers = await prisma.user.findMany({
    where: { id: { not: { startsWith: idPrefix } } },
    select: { id: true },
    take: 10,
  });
  const buyerIds = [
    ...realUsers.map((user) => user.id),
    ...makerNames.map((_, index) => userId(index)),
  ];
  let created = 0;
  for (const [buyerIndex, buyerId] of buyerIds.entries()) {
    const planLength = buyerIndex < realUsers.length ? orderPlan.length : 2;
    for (let planIndex = 0; planIndex < planLength; planIndex++) {
      const plan = orderPlan[(planIndex + buyerIndex) % orderPlan.length]!;
      const itemIndex = (plan.itemIndex + buyerIndex) % shopItems.length;
      const item = shopItems[itemIndex]!;
      const createdAt = new Date(now.getTime() - plan.daysAgo * secondsPerDay * 1000);
      const settledAt = new Date(createdAt.getTime() + secondsPerDay * 1000);
      const orderId = `${idPrefix}order-${buyerIndex + 1}-${planIndex + 1}`;
      const data = {
        userId: buyerId,
        itemId: `${idPrefix}item-${itemIndex + 1}`,
        quantity: plan.quantity,
        creditsSpent: item.price * plan.quantity,
        status: plan.status,
        note: `${item.name} × ${plan.quantity}`,
        fulfillmentNote:
          plan.status === "FULFILLED"
            ? fulfillmentNotes[(buyerIndex + planIndex) % fulfillmentNotes.length]
            : null,
        fulfilledAt: plan.status === "FULFILLED" ? settledAt : null,
        cancelledAt: plan.status === "CANCELLED" ? settledAt : null,
        createdAt,
      };
      await prisma.shopOrder.upsert({
        where: { id: orderId },
        update: data,
        create: { id: orderId, ...data },
      });
      created += 1;
    }
  }
  return created;
}

async function clearRows(): Promise<void> {
  // orders on real accounts don't cascade, and they block deleting the items
  const orders = await prisma.shopOrder.deleteMany({
    where: { id: { startsWith: idPrefix } },
  });
  console.log(`cleared ${orders.count} orders`);
  await clearReviews(idPrefix);
  // projects, submissions, votes and hackatime days cascade from the user
  const users = await prisma.user.deleteMany({
    where: { id: { startsWith: idPrefix } },
  });
  const items = await prisma.shopItem.deleteMany({
    where: { id: { startsWith: idPrefix } },
  });
  console.log(`cleared ${users.count} users and ${items.count} shop items`);
}

async function seedShop(): Promise<void> {
  for (const [index, item] of shopItems.entries()) {
    const itemId = `${idPrefix}item-${index + 1}`;
    const data = {
      name: item.name,
      description: item.description,
      imageUrl: item.imageUrl,
      price: item.price,
      stock: item.stock,
      maxPerUser: item.maxPerUser ?? -1,
      isPinned: item.isPinned,
      category: item.category,
      costCents: item.price * 40,
      sourcingUrl: "https://example.com/dummy-source",
      sourcingNotes: "dummy sourcing note",
      isActive: true,
    };
    const regionPrices = regionOverrides[item.name] ?? [];
    await prisma.shopItem.upsert({
      where: { id: itemId },
      update: { ...data, regionPrices: { deleteMany: {}, create: regionPrices } },
      create: { id: itemId, ...data, regionPrices: { create: regionPrices } },
    });
  }
}

async function seedMakers(now: Date): Promise<void> {
  for (const [index, name] of makerNames.entries()) {
    const makerId = userId(index);
    const hackatimeUid = `${idPrefix}uid-${index + 1}`;
    const data = {
      name,
      displayName: name.split(" ")[0]!.toLowerCase(),
      email: `${makerId}@example.test`,
      hackatimeUid,
      hackatimeLinkedAt: now,
      creditsBalance: 5 + ((index * 37) % 90),
    };
    await prisma.user.upsert({
      where: { id: makerId },
      update: data,
      create: { id: makerId, ...data },
    });

    const streakLength = streakLengths[index]!;
    for (let offset = 0; offset < streakLength; offset++) {
      const day = dayKeyUTC(
        new Date(now.getTime() - offset * secondsPerDay * 1000),
      );
      const seconds = streakDaySeconds + ((index + offset) % 4) * 1800;
      await prisma.hackatimeDay.upsert({
        where: { userId_day: { userId: makerId, day } },
        update: { hackatimeUid, seconds },
        create: { userId: makerId, day, hackatimeUid, seconds },
      });
    }
  }
}

async function seedProjects(): Promise<void> {
  for (const [index, [title, description, track]] of projectIdeas.entries()) {
    const ownerId = userId(index % makerNames.length);
    const projectId = `${idPrefix}project-${index + 1}`;
    const submissionId = `${idPrefix}submission-${index + 1}`;
    const zineFile = index < zineCovers.length ? zineCovers[index] : undefined;
    const hasThumbnail = index % 4 !== 3;
    const thumbnailFile = thumbnails[index % thumbnails.length]!;
    const projectData = {
      userId: ownerId,
      title,
      description,
      track,
      thumbnailUrl: hasThumbnail ? `${imageOrigin}/${thumbnailFile}` : null,
      zineUrl: zineFile ? `${imageOrigin}/${zineFile}` : null,
      githubUrl: `${imageOrigin}/dummy/${projectId}`,
      demoUrl:
        index % 3 === 0 ? `${imageOrigin}/dummy/${projectId}/demo` : null,
    };
    await prisma.project.upsert({
      where: { id: projectId },
      update: projectData,
      create: { id: projectId, ...projectData },
    });

    const submissionData = {
      userId: ownerId,
      projectId,
      title,
      description,
      status: index % 5 === 4 ? ("ACCEPTED" as const) : ("SUBMITTED" as const),
      hackatimeHours: 4 + ((index * 7) % 30) + (index % 2) * 0.5,
    };
    await prisma.submission.upsert({
      where: { id: submissionId },
      update: submissionData,
      create: { id: submissionId, ...submissionData },
    });

    // varied vote counts, never from the owner
    const voteCount = (index * 5) % makerNames.length;
    for (let voter = 1; voter <= voteCount; voter++) {
      const voterId = userId((index + voter) % makerNames.length);
      if (voterId === ownerId) continue;
      const voteId = `${idPrefix}vote-${index + 1}-${voter}`;
      await prisma.vote.upsert({
        where: { id: voteId },
        update: {},
        create: { id: voteId, submissionId, userId: voterId },
      });
    }
  }
}

async function main(): Promise<void> {
  if (process.argv.includes("--clear")) {
    await clearRows();
    return;
  }

  const now = new Date();
  await seedShop();
  await seedMakers(now);
  await seedProjects();
  const orderCount = await seedOrders(now);
  const reviewCount = await seedReviews(idPrefix, now);

  console.log(
    `seeded ${shopItems.length} shop items, ${makerNames.length} makers with live streaks, ` +
      `${projectIdeas.length} shipped projects, ${orderCount} orders, ${reviewCount} reviewed ships`,
  );
  console.log("remove with: bun run seed:showcase --clear");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
