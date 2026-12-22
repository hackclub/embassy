import { beforeEach, describe, expect, mock, test } from "bun:test";

type Row = Record<string, unknown>;

const ranks: Record<string, number> = {
  PARTICIPANT: 0,
  ORGANIZER: 1,
  ADMIN: 2,
  SUPERADMIN: 3,
};

mock.module("@/lib/org", () => ({
  ROLE_RANK: ranks,
  hasRole: (role: string, minRole: string) =>
    (ranks[role] ?? -1) >= (ranks[minRole] ?? 0),
}));

const auditLog = mock<(params: unknown) => Promise<undefined>>(
  async () => undefined,
);
mock.module("@/lib/audit", () => ({ auditLog }));

let existingItem: Row | null = null;
let updateManyCount = 1;
let deleteError: unknown = null;
let orderCountQueue: number[] = [0];
let orderCountIndex = 0;

function nextOrderCount(): number {
  const index = Math.min(orderCountIndex, orderCountQueue.length - 1);
  orderCountIndex += 1;
  return orderCountQueue[index] ?? 0;
}

const createItem = mock(async (args: { data: Row }) => ({
  id: "item-1",
  ...args.data,
}));
const updateItem = mock(async (args: { where: { id: string }; data: Row }) => ({
  id: args.where.id,
  ...args.data,
}));
const findItem = mock(async (): Promise<Row | null> => existingItem);
const updateManyItems = mock(async () => ({ count: updateManyCount }));
const removeItem = mock(async () => {
  if (deleteError) throw deleteError;
  return { id: "item-1" };
});
const countOrders = mock(async () => nextOrderCount());

mock.module("@/lib/prisma", () => ({
  prisma: {
    shopItem: {
      create: createItem,
      update: updateItem,
      findUnique: findItem,
      updateMany: updateManyItems,
      delete: removeItem,
    },
    shopOrder: { count: countOrders },
    shopGift: { count: async () => 0 },
  },
}));

const service = await import("./shop-admin.service");

const admin = { id: "admin-1", role: "ADMIN" as const };
const superadmin = { id: "super-1", role: "SUPERADMIN" as const };
const participant = { id: "user-1", role: "PARTICIPANT" as const };

const storedItem: Row = {
  id: "item-1",
  name: "Sticker",
  description: null,
  imageUrl: null,
  price: 10,
  category: null,
  stock: null,
  maxPerUser: -1,
  isActive: true,
  isPinned: false,
  regionPrices: [{ region: "gb", price: 5, hidden: false, costCents: 300 }],
};

function auditActions(): unknown[] {
  return auditLog.mock.calls.map(
    ([params]) => (params as { action?: unknown }).action,
  );
}

beforeEach(() => {
  auditLog.mockClear();
  createItem.mockClear();
  updateItem.mockClear();
  findItem.mockClear();
  updateManyItems.mockClear();
  removeItem.mockClear();
  countOrders.mockClear();

  existingItem = { ...storedItem };
  updateManyCount = 1;
  deleteError = null;
  orderCountQueue = [0];
  orderCountIndex = 0;
});

describe("createShopItem", () => {
  test("rejects a non-admin before touching the database", async () => {
    await expect(
      service.createShopItem(participant, {
        name: "Sticker",
        price: 10,
        stock: null,
        maxPerUser: -1,
        isActive: true,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });

    expect(createItem).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("rejects a negative price", async () => {
    await expect(
      service.createShopItem(admin, {
        name: "Sticker",
        price: -5,
        stock: null,
        maxPerUser: -1,
        isActive: true,
      }),
    ).rejects.toMatchObject({ code: "invalid" });

    expect(createItem).not.toHaveBeenCalled();
  });

  test("rejects a name that is too short", async () => {
    await expect(
      service.createShopItem(admin, {
        name: "x",
        price: 10,
        stock: null,
        maxPerUser: -1,
        isActive: true,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  test("creates region rows alongside the item and drops blank ones", async () => {
    await service.createShopItem(admin, {
      name: "Yubikey",
      price: "60",
      stock: "",
      maxPerUser: -1,
      regionalPrices: [
        { region: "in", price: 45, hidden: false },
        { region: "us", price: null, hidden: true },
        { region: "ca", price: null, hidden: false },
      ],
    });

    const args = createItem.mock.calls[0]?.[0] as { data: Row };
    expect(args.data.regionPrices).toEqual({
      create: [
        { region: "in", price: 45, hidden: false },
        { region: "us", price: null, hidden: true },
      ],
    });
  });

  test("rejects an unknown region", async () => {
    await expect(
      service.createShopItem(admin, {
        name: "Yubikey",
        price: "60",
        stock: "",
        maxPerUser: -1,
        regionalPrices: [{ region: "mars" as "us", price: 1, hidden: false }],
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    expect(createItem).not.toHaveBeenCalled();
  });

  test("replaces region rows on update only when provided", async () => {
    existingItem = { ...storedItem };
    await service.updateShopItem(admin, "item-1", {
      regionalPrices: [{ region: "gb", price: 9, hidden: false }],
    });
    const withRows = updateItem.mock.calls[0]?.[0] as { data: Row };
    expect(withRows.data.regionPrices).toEqual({
      deleteMany: {},
      create: [{ region: "gb", price: 9, hidden: false, costCents: 300 }],
    });

    updateItem.mockClear();
    await service.updateShopItem(admin, "item-1", { name: "Renamed" });
    const withoutRows = updateItem.mock.calls[0]?.[0] as { data: Row };
    expect(withoutRows.data.regionPrices).toBeUndefined();
  });

  test("creates with normalised nulls and defaults, then audits", async () => {
    await service.createShopItem(admin, {
      name: "  Sticker  ",
      price: "10",
      imageUrl: "",
      stock: "",
      maxPerUser: -1,
      isActive: true,
    });

    expect(createItem).toHaveBeenCalledWith({
      data: {
        name: "Sticker",
        description: null,
        imageUrl: null,
        price: 10,
        category: null,
        stock: null,
        maxPerUser: -1,
        grantAmountCents: null,
        costCents: null,
        sourcingUrl: null,
        sourcingNotes: null,
        separateQueue: false,
        isActive: true,
        isPinned: false,
      },
      include: { regionPrices: true },
    });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "ShopItem",
        entityId: "item-1",
        action: "SHOP_ITEM_CREATED",
        actor: "admin-1",
        actorType: "ADMIN",
        afterValue: expect.objectContaining({ name: "Sticker", price: 10 }),
      }),
    );
    expect(auditActions()).toEqual(["SHOP_ITEM_CREATED"]);
  });

  test("converts a whole-dollar grant amount to cents on create", async () => {
    await service.createShopItem(admin, {
      name: "SSD grant",
      price: 112,
      stock: null,
      maxPerUser: -1,
      grantAmountDollars: "50",
    });

    const args = createItem.mock.calls[0]?.[0] as { data: Row };
    expect(args.data.grantAmountCents).toBe(5000);
  });

  test("rejects a non-whole grant amount on create", async () => {
    await expect(
      service.createShopItem(admin, {
        name: "SSD grant",
        price: 112,
        stock: null,
        maxPerUser: -1,
        grantAmountDollars: "50.5",
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("updateShopItem", () => {
  test("rejects an item that no longer exists", async () => {
    existingItem = null;

    await expect(
      service.updateShopItem(admin, "item-1", { price: 25 }),
    ).rejects.toMatchObject({
      code: "not_found",
    });

    expect(updateItem).not.toHaveBeenCalled();
  });

  test("rejects a non-admin", async () => {
    await expect(
      service.updateShopItem(participant, "item-1", { price: 25 }),
    ).rejects.toMatchObject({ code: "forbidden" });

    expect(updateItem).not.toHaveBeenCalled();
  });

  test("updates only the price", async () => {
    await service.updateShopItem(admin, "item-1", { price: 25 });

    const args = updateItem.mock.calls[0]?.[0] as {
      where: { id: string };
      data: Row;
    };
    expect(args.where).toEqual({ id: "item-1" });
    expect(args.data).toEqual({ price: 25 });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "ShopItem",
        entityId: "item-1",
        action: "SHOP_ITEM_UPDATED",
        actor: "admin-1",
        actorType: "ADMIN",
        afterValue: expect.objectContaining({ name: "Sticker", price: 25 }),
      }),
    );
    expect(auditActions()).toEqual(["SHOP_ITEM_UPDATED"]);
  });

  test("pins on create and toggles the pin through an update", async () => {
    await service.createShopItem(admin, {
      name: "Poster",
      price: 5,
      stock: "",
      maxPerUser: -1,
      isPinned: true,
    });
    const created = createItem.mock.calls.at(-1)?.[0] as { data: Row };
    expect(created.data.isPinned).toBe(true);

    await service.updateShopItem(admin, "item-1", { isPinned: false });
    const updated = updateItem.mock.calls.at(-1)?.[0] as { data: Row };
    expect(updated.data).toEqual({ isPinned: false });
  });

  test("renames the item without touching the other fields", async () => {
    await service.updateShopItem(admin, "item-1", { name: "Mug" });

    const args = updateItem.mock.calls[0]?.[0] as { data: Row };
    expect(args.data).toEqual({ name: "Mug" });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        afterValue: expect.objectContaining({ name: "Mug", price: 10 }),
      }),
    );
  });

  test("converts a whole-dollar grant amount to cents on update", async () => {
    await service.updateShopItem(admin, "item-1", { grantAmountDollars: "20" });

    const args = updateItem.mock.calls[0]?.[0] as { data: Row };
    expect(args.data).toEqual({ grantAmountCents: 2000 });
  });

  test("clears the grant amount on update when emptied", async () => {
    await service.updateShopItem(admin, "item-1", { grantAmountDollars: null });

    const args = updateItem.mock.calls[0]?.[0] as { data: Row };
    expect(args.data).toEqual({ grantAmountCents: null });
  });
});

describe("setShopItemActive", () => {
  test("flips an active item to hidden and audits", async () => {
    const result = await service.setShopItemActive(admin, "item-1");

    expect(result).toEqual({ name: "Sticker", isActive: false });
    expect(updateManyItems).toHaveBeenCalledWith({
      where: { id: "item-1", isActive: true },
      data: { isActive: false },
    });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SHOP_ITEM_VISIBILITY_CHANGED",
        beforeValue: { isActive: true },
        afterValue: { isActive: false },
      }),
    );
  });

  test("flips a hidden item back to visible", async () => {
    existingItem = { ...storedItem, isActive: false };

    const result = await service.setShopItemActive(admin, "item-1");

    expect(result).toEqual({ name: "Sticker", isActive: true });
  });

  test("raises a conflict when the row changed underneath", async () => {
    updateManyCount = 0;

    await expect(
      service.setShopItemActive(admin, "item-1"),
    ).rejects.toMatchObject({
      code: "conflict",
    });

    expect(auditLog).not.toHaveBeenCalled();
  });

  test("rejects a missing item", async () => {
    existingItem = null;

    await expect(
      service.setShopItemActive(admin, "item-1"),
    ).rejects.toMatchObject({
      code: "not_found",
    });

    expect(updateManyItems).not.toHaveBeenCalled();
  });
});

describe("setShopItemPinned", () => {
  test("rejects a non-admin before touching the database", async () => {
    await expect(
      service.setShopItemPinned(participant, "item-1"),
    ).rejects.toMatchObject({
      code: "forbidden",
    });

    expect(findItem).not.toHaveBeenCalled();
    expect(updateManyItems).not.toHaveBeenCalled();
  });

  test("pins an unpinned item without touching visibility and audits", async () => {
    const result = await service.setShopItemPinned(admin, "item-1");

    expect(result).toEqual({ name: "Sticker", isPinned: true });
    expect(updateManyItems).toHaveBeenCalledWith({
      where: { id: "item-1", isPinned: false },
      data: { isPinned: true },
    });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SHOP_ITEM_PIN_CHANGED",
        beforeValue: { isPinned: false },
        afterValue: { isPinned: true },
      }),
    );
  });

  test("unpins a pinned item", async () => {
    existingItem = { ...storedItem, isPinned: true };

    const result = await service.setShopItemPinned(admin, "item-1");

    expect(result).toEqual({ name: "Sticker", isPinned: false });
    expect(updateManyItems).toHaveBeenCalledWith({
      where: { id: "item-1", isPinned: true },
      data: { isPinned: false },
    });
  });

  test("raises a conflict when the row changed underneath", async () => {
    updateManyCount = 0;

    await expect(
      service.setShopItemPinned(admin, "item-1"),
    ).rejects.toMatchObject({
      code: "conflict",
    });

    expect(auditLog).not.toHaveBeenCalled();
  });
});

describe("deleteShopItem", () => {
  test("rejects a plain admin", async () => {
    await expect(service.deleteShopItem(admin, "item-1")).rejects.toMatchObject(
      {
        code: "forbidden",
      },
    );

    expect(findItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });

  test("refuses to delete an item with orders and audits the refusal", async () => {
    orderCountQueue = [2];

    await expect(
      service.deleteShopItem(superadmin, "item-1"),
    ).rejects.toMatchObject({
      code: "has_orders",
    });

    expect(removeItem).not.toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SHOP_ITEM_DELETE_REFUSED",
        actor: "super-1",
        afterValue: { orderCount: 2 },
      }),
    );
    expect(auditActions()).toEqual(["SHOP_ITEM_DELETE_REFUSED"]);
  });

  test("lets a superadmin delete an unreferenced item", async () => {
    const result = await service.deleteShopItem(superadmin, "item-1");

    expect(result).toEqual({ name: "Sticker" });
    expect(removeItem).toHaveBeenCalledWith({ where: { id: "item-1" } });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SHOP_ITEM_DELETED",
        actor: "super-1",
        actorType: "ADMIN",
      }),
    );
  });

  test("maps a foreign key violation to has_orders", async () => {
    orderCountQueue = [0, 1];
    deleteError = { code: "P2003" };

    await expect(
      service.deleteShopItem(superadmin, "item-1"),
    ).rejects.toMatchObject({
      code: "has_orders",
    });

    expect(removeItem).toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SHOP_ITEM_DELETE_REFUSED",
        afterValue: { orderCount: 1 },
      }),
    );
  });
});

describe("item cost fields", () => {
  test("saves cost, sourcing and queue on create", async () => {
    await service.createShopItem(admin, {
      name: "Passport",
      price: "50",
      stock: "",
      maxPerUser: -1,
      costCents: 2300,
      sourcingUrl: "https://example.com/buy",
      sourcingNotes: "  order in bulk ",
      separateQueue: true,
    });
    const call = createItem.mock.calls.at(-1)?.[0] as { data: Row };
    expect(call.data).toMatchObject({
      costCents: 2300,
      sourcingUrl: "https://example.com/buy",
      sourcingNotes: "order in bulk",
      separateQueue: true,
    });
  });

  test("rejects a negative cost and a non-https sourcing link", async () => {
    await expect(
      service.createShopItem(admin, { name: "Mug", price: "5", stock: "", maxPerUser: "", costCents: -1 }),
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      service.createShopItem(admin, {
        name: "Mug",
        price: "5",
        stock: "",
        maxPerUser: "",
        sourcingUrl: "http://example.com",
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  test("updates only the cost fields that are given", async () => {
    existingItem = { ...storedItem };
    await service.updateShopItem(admin, "item-1", { costCents: 800 });
    const call = updateItem.mock.calls.at(-1)?.[0] as { data: Row };
    expect(call.data).toEqual({ costCents: 800 });
  });
});

