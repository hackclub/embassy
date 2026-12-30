import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

type Campaign = {
  id: string;
  name: string;
  message: string;
  segment: string;
  status: string;
  cancelRequestedAt: Date | null;
  startedAt: Date | null;
};

type Delivery = {
  id: string;
  campaignId: string;
  userId: string;
  status: string;
  attempts: number;
  errorCode: string | null;
  skipReason: string | null;
  sentAt: Date | null;
};

let campaigns: Campaign[];
let deliveries: Delivery[];
let claimedRows: Array<{ id: string; campaignId: string; userId: string; attempts: number }>;
let audienceRows: Array<Record<string, unknown>>;
let nextSendError: Error | null;
let cancelOnSecondCampaignLookup: boolean;
let cancelLookupCount: number;
let usersById: Record<string, MockUser>;
let statRow: Record<string, unknown>;

type MockUser = {
  slackId: string;
  slackDmConsent: "ALLOWED" | "DENIED";
  slackUnreachableAt: Date | null;
  displayName: string;
  name: string;
  createdAt: Date;
};

const findCampaign = mock(async (args: { where: { id: string }; select?: unknown }) => {
  const campaign = campaigns.find((c) => c.id === args.where.id);
  if (!campaign) return null;
  if (args.select) {
    const select = args.select as Record<string, boolean | object>;
    if (select.cancelRequestedAt) {
      cancelLookupCount += 1;
      if (cancelOnSecondCampaignLookup && cancelLookupCount >= 2) {
        campaign.cancelRequestedAt = new Date();
        cancelOnSecondCampaignLookup = false;
      }
    }
    const out: Record<string, unknown> = {};
    if (select.id) out.id = campaign.id;
    if (select.status) out.status = campaign.status;
    if (select.message) out.message = campaign.message;
    if (select.cancelRequestedAt) out.cancelRequestedAt = campaign.cancelRequestedAt;
    return out;
  }
  return campaign;
});

const updateCampaign = mock(async (args: { where: { id: string }; data: Partial<Campaign> }) => {
  const campaign = campaigns.find((c) => c.id === args.where.id);
  if (campaign) Object.assign(campaign, args.data);
  return campaign;
});
const updateManyCampaign = mock(async () => ({ count: 1 }));
const findManyCampaign = mock(async () => campaigns);
const createManyDelivery = mock(async (args: { data: Array<{ campaignId: string; userId: string }> }) => {
  for (const row of args.data) {
    if (deliveries.some((d) => d.campaignId === row.campaignId && d.userId === row.userId)) continue;
    deliveries.push({
      id: `hd${deliveries.length + 1}`,
      campaignId: row.campaignId,
      userId: row.userId,
      status: "QUEUED",
      attempts: 0,
      errorCode: null,
      skipReason: null,
      sentAt: null,
    });
  }
  return { count: args.data.length };
});
const updateDelivery = mock(async (args: { where: { id: string }; data: Partial<Delivery> }) => {
  const delivery = deliveries.find((d) => d.id === args.where.id);
  if (delivery) Object.assign(delivery, args.data);
  return delivery;
});
const updateManyDelivery = mock(async () => ({ count: 0 }));
const findUniqueUser = mock(async (args: { where: { id: string } }) => usersById[args.where.id] ?? null);
const updateUser = mock(async () => ({}));
const findManyProject = mock(async () => []);

const queryRawUnsafe = mock(async (sql: string) => {
  if (sql.includes('UPDATE "SlackCampaignDelivery"')) return claimedRows;
  if (sql.includes("SELECT p.title")) return [statRow];
  return audienceRows;
});
const executeRawUnsafe = mock(async () => 1);
const findManyDelivery = mock(async () => deliveries);
const groupByDelivery = mock(async () => [
  { campaignId: "c1", status: "SENT", _count: { _all: 1 } },
  { campaignId: "c2", status: "QUEUED", _count: { _all: 1 } },
]);

mock.module("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: findUniqueUser, findMany: async () => [], update: updateUser },
    project: { findMany: findManyProject },
    slackCampaign: {
      findUnique: findCampaign,
      findMany: findManyCampaign,
      update: updateCampaign,
      updateMany: updateManyCampaign,
    },
    slackCampaignDelivery: {
      createMany: createManyDelivery,
      update: updateDelivery,
      updateMany: updateManyDelivery,
      findMany: findManyDelivery,
      groupBy: groupByDelivery,
    },
    $queryRawUnsafe: queryRawUnsafe,
    $executeRawUnsafe: executeRawUnsafe,
  },
}));

const realSlackApi = await import("@/lib/slack-api");
// bun keeps a mocked module registered after mock.restore(); ?real loads a clean copy
const slackApiWithQuery: string = "@/lib/slack-api?real";
const cleanSlackApi = (await import(slackApiWithQuery)) as typeof import("@/lib/slack-api");
const realSlackOutreach = await import("@/lib/slack-outreach");
const { SlackApiError } = realSlackApi;
const openDm = mock(async (_token: string, slackId: string) => {
  if (nextSendError) throw nextSendError;
  return `D-${slackId}`;
});
const postDm = mock(async () => {
  if (nextSendError) throw nextSendError;
  return "1.000";
});
mock.module("@/lib/slack-api", () => ({
  ...realSlackApi,
  openDm,
  postDm,
}));

mock.module("@/lib/slack-outreach", () => ({
  outreachAllowlist: () => ["U1", "U2", "U3", "U4"],
  outreachAllowed: (slackId: string) => ["U1", "U2", "U3", "U4"].includes(slackId),
  outreachDenyAction: async () => ({}),
  isSlackOutreachEnabled: () => true,
  buildConsentDm: () => ({}),
  loadChannelMemberIds: async () => new Set(),
  sendOutreachDm: async () => ({ ok: true }),
  nextSpacingMs: () => 0,
}));

const { storedSlackBlocks } = await import("@/lib/slack-blocks");
const { queueCampaign, drainCampaignDeliveriesBatch, drainCampaignDeliveriesBurst, sendCampaignDm } =
  await import("@/lib/services/slack-campaign.service");

beforeEach(() => {
  process.env.SLACK_BOT_TOKEN = "token";
  process.env.SLACK_OUTREACH_ALLOWED_SLACK_IDS = "U1,U2,U3,U4";
  mock.clearAllMocks();
  campaigns = [
    {
      id: "c1",
      name: "Nudge",
      message: "Hey {name}, keep shipping!",
      segment: "PROJECT_NO_JOURNAL",
      status: "DRAFT",
      cancelRequestedAt: null,
      startedAt: null,
    },
  ];
  deliveries = [];
  claimedRows = [];
  audienceRows = [];
  nextSendError = null;
  cancelOnSecondCampaignLookup = false;
  cancelLookupCount = 0;
  statRow = { projectTitle: "Rocket", projectCount: 1 };
  usersById = {
    u1: {
      slackId: "U1",
      slackDmConsent: "ALLOWED",
      slackUnreachableAt: null,
      displayName: "Alex",
      name: "Alex Chen",
      createdAt: new Date(Date.now() - 3 * 24 * 3600 * 1000),
    },
    u2: {
      slackId: "U2",
      slackDmConsent: "DENIED",
      slackUnreachableAt: null,
      displayName: "Quiet",
      name: "Quiet Rose",
      createdAt: new Date(),
    },
    u3: {
      slackId: "U3",
      slackDmConsent: "ALLOWED",
      slackUnreachableAt: null,
      displayName: "Sam",
      name: "Sam Lee",
      createdAt: new Date(),
    },
  };
});

afterEach(() => {
  delete process.env.SLACK_BOT_TOKEN;
  delete process.env.SLACK_OUTREACH_ALLOWED_SLACK_IDS;
});

afterAll(() => {
  mock.restore();
  mock.module("@/lib/slack-api", () => ({ ...cleanSlackApi }));
  mock.module("@/lib/slack-outreach", () => realSlackOutreach);
});

describe("queueCampaign", () => {
  it("queues only the segment's members and activates the campaign", async () => {
    audienceRows = [
      { id: "u1", slackId: "U1", createdAt: new Date(), projectCount: 1, shipped: false, rejected: false, lastActivityAt: new Date() },
      { id: "u3", slackId: "U3", createdAt: new Date(), projectCount: 0, shipped: false, rejected: false, lastActivityAt: new Date() },
    ];
    const result = await queueCampaign("c1");
    expect(result.error).toBeUndefined();
    expect(createManyDelivery).toHaveBeenCalledWith({
      data: [{ campaignId: "c1", userId: "u1" }],
      skipDuplicates: true,
    });
    expect(updateCampaign).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "ACTIVE", startedAt: expect.any(Date), cancelRequestedAt: null },
      }),
    );
  });

  it("refuses to re-send a cancelled campaign", async () => {
    campaigns[0]!.status = "CANCELLED";
    const result = await queueCampaign("c1");
    expect(result.error).toContain("cancelled");
    expect(createManyDelivery).not.toHaveBeenCalled();
  });

  it("queues every segment member for the ALL audience", async () => {
    campaigns[0]!.segment = "ALL";
    audienceRows = [
      { id: "u1", slackId: "U1", createdAt: new Date(), projectCount: 1, shipped: false, rejected: false, lastActivityAt: new Date() },
      { id: "u3", slackId: "U3", createdAt: new Date(), projectCount: 1, shipped: false, rejected: false, lastActivityAt: new Date() },
    ];
    const result = await queueCampaign("c1");
    expect(result.error).toBeUndefined();
    expect(createManyDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          { campaignId: "c1", userId: "u1" },
          { campaignId: "c1", userId: "u3" },
        ]),
      }),
    );
  });
});

describe("drainCampaignDeliveriesBatch", () => {
  function delivery(id: string, userId: string): Delivery {
    return { id, campaignId: "c1", userId, status: "QUEUED", attempts: 1, errorCode: null, skipReason: null, sentAt: null };
  }

  it("sends claimed deliveries for consenting allowlisted users", async () => {
    claimedRows = [{ id: "hd1", campaignId: "c1", userId: "u1", attempts: 1 }];
    deliveries = [delivery("hd1", "u1")];
    campaigns[0]!.status = "ACTIVE";
    const result = await drainCampaignDeliveriesBatch();
    expect(openDm).toHaveBeenCalledWith("token", "U1");
    expect(postDm).toHaveBeenCalled();
    expect(updateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "hd1" },
        data: expect.objectContaining({ status: "SENT" }),
      }),
    );
    expect(result.sent).toBe(1);
  });

  it("skips opted-out users without calling Slack", async () => {
    claimedRows = [{ id: "hd2", campaignId: "c1", userId: "u2", attempts: 1 }];
    const result = await drainCampaignDeliveriesBatch();
    expect(openDm).not.toHaveBeenCalled();
    expect(updateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "hd2" },
        data: expect.objectContaining({ status: "SKIPPED", skipReason: "consent_withdrawn" }),
      }),
    );
    expect(result.skipped).toBe(1);
  });

  it("skips unreachable and non-allowlisted users", async () => {
    claimedRows = [
      { id: "hd3", campaignId: "c1", userId: "u1", attempts: 1 },
      { id: "hd4", campaignId: "c1", userId: "u3", attempts: 1 },
    ];
    usersById.u1 = { ...usersById.u1!, slackUnreachableAt: new Date() };
    usersById.u3 = { ...usersById.u3!, slackId: "U9" };
    const result = await drainCampaignDeliveriesBatch();
    expect(openDm).not.toHaveBeenCalled();
    expect(result.skipped).toBe(2);
  });

  it("stops mid-batch when the campaign is cancelled and requeues the rest", async () => {
    claimedRows = [
      { id: "hd1", campaignId: "c1", userId: "u1", attempts: 1 },
      { id: "hd5", campaignId: "c1", userId: "u3", attempts: 1 },
    ];
    deliveries = [delivery("hd1", "u1"), delivery("hd5", "u3")];
    campaigns[0]!.status = "ACTIVE";
    cancelOnSecondCampaignLookup = true;
    const result = await drainCampaignDeliveriesBatch();
    expect(openDm).toHaveBeenCalledTimes(1);
    expect(updateManyDelivery).toHaveBeenCalledWith({
      where: { id: { in: ["hd5"] } },
      data: expect.objectContaining({ status: "QUEUED", attempts: { decrement: 1 } }),
    });
    expect(result.sent).toBe(1);
  });

  it("marks permanent failures unreachable on the user", async () => {
    claimedRows = [{ id: "hd6", campaignId: "c1", userId: "u1", attempts: 1 }];
    campaigns[0]!.status = "ACTIVE";
    nextSendError = new SlackApiError("chat.postMessage", "user_not_found", 200, null);
    const result = await drainCampaignDeliveriesBatch();
    expect(updateUser).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: expect.objectContaining({ slackUnreachableReason: "user_not_found" }),
    });
    expect(result.unreachable).toBe(1);
  });

  it("fails a delivery after the third transient failure", async () => {
    claimedRows = [{ id: "hd7", campaignId: "c1", userId: "u1", attempts: 3 }];
    campaigns[0]!.status = "ACTIVE";
    nextSendError = new SlackApiError("chat.postMessage", "ratelimited", 429, 5);
    const result = await drainCampaignDeliveriesBatch();
    expect(result.failed).toBe(1);
    expect(updateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "hd7" },
        data: expect.objectContaining({ status: "FAILED", errorCode: "ratelimited" }),
      }),
    );
  });

  it("requeues an unknown code and keeps the user reachable", async () => {
    claimedRows = [{ id: "hd9", campaignId: "c1", userId: "u1", attempts: 1 }];
    campaigns[0]!.status = "ACTIVE";
    nextSendError = new SlackApiError("chat.postMessage", "something_new", 200, null);
    const result = await drainCampaignDeliveriesBatch();
    expect(result.error).toBeUndefined();
    expect(updateUser).not.toHaveBeenCalled();
    expect(updateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "hd9" },
        data: { status: "QUEUED", errorCode: "something_new" },
      }),
    );
  });

  it("aborts on a config failure and leaves the row queued", async () => {
    claimedRows = [{ id: "hd8", campaignId: "c1", userId: "u1", attempts: 1 }];
    campaigns[0]!.status = "ACTIVE";
    nextSendError = new SlackApiError("chat.postMessage", "invalid_auth", 200, null);
    const result = await drainCampaignDeliveriesBatch();
    expect(updateDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "hd8" },
        data: expect.objectContaining({ status: "QUEUED", attempts: { decrement: 1 } }),
      }),
    );
    expect(result.error).toContain("invalid_auth");
  });
});

describe("sendCampaignDm", () => {
  it("posts a message with a stop-DMs button and the delivery id as dedupe key", async () => {
    const outcome = await sendCampaignDm({ slackId: "U1", deliveryId: "hd1", message: "hi" });
    expect(outcome.ok).toBe(true);
    expect(postDm).toHaveBeenCalledWith(
      "token",
      "D-U1",
      expect.objectContaining({
        text: "hi",
        blocks: expect.arrayContaining([
          expect.objectContaining({ type: "actions" }),
        ]),
      }),
      "hd1",
    );
  });

  it("leaves out the button when the message links to unsubscribe, and tags link buttons", async () => {
    postDm.mockClear();
    const blocks = storedSlackBlocks([
      { kind: "actions", buttons: [{ label: "Go", url: "https://example.com/go", style: "primary" }] },
      { kind: "context", text: "<https://example.com/unsubscribe|unsubscribe>" },
    ]);
    await sendCampaignDm({ slackId: "U1", deliveryId: "hd1", message: "hi", blocks });
    const sent = JSON.stringify(postDm.mock.calls[0]);
    expect(sent).not.toContain("Stop update DMs");
    expect(sent).toContain('"value":"hd1"');
  });

  it("reports config when no bot token is set", async () => {
    delete process.env.SLACK_BOT_TOKEN;
    const outcome = await sendCampaignDm({ slackId: "U1", deliveryId: "hd1", message: "hi" });
    expect(outcome).toEqual({ ok: false, failureClass: "config", code: "slack_disabled" });
  });
});
describe("drainCampaignDeliveriesBurst", () => {
  it("keeps claiming until a batch comes back empty", async () => {
    const batches = [
      { claimed: 30, sent: 28, skipped: 2 },
      { claimed: 30, sent: 30 },
      { claimed: 0, sent: 0 },
    ];
    const drain = mock(async () => batches.shift() ?? { claimed: 0, sent: 0 });

    const result = await drainCampaignDeliveriesBurst({ drain });

    expect(drain).toHaveBeenCalledTimes(3);
    expect(result.sent).toBe(58);
    expect(result.skipped).toBe(2);
    expect(result.claimed).toBe(60);
  });

  it("stops once the deadline passes", async () => {
    const drain = mock(async () => ({ claimed: 30, sent: 30 }));

    const result = await drainCampaignDeliveriesBurst({ drain, deadlineMs: 0 });

    expect(drain).toHaveBeenCalledTimes(1);
    expect(result.sent).toBe(30);
  });

  it("returns the first error and keeps the counts from earlier batches", async () => {
    const drain = mock(
      async (): Promise<{ error?: string; claimed?: number; sent?: number }> => ({
        claimed: 30,
        sent: 30,
      }),
    );
    drain.mockImplementationOnce(async () => ({ claimed: 30, sent: 30 }));
    drain.mockImplementationOnce(async () => ({ error: "Could not claim campaign rows: boom" }));

    const result = await drainCampaignDeliveriesBurst({ drain });

    expect(result.error).toContain("boom");
    expect(result.sent).toBe(30);
  });
});
