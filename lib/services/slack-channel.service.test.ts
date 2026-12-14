import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  mock,
} from "bun:test";

type ClaimedPost = {
  id: string;
  channelId: string;
  message: string;
  blocks: unknown;
  attempts: number;
};

let claimedRows: ClaimedPost[];
let nextSendError: Error | null;

const updatePost = mock(
  async (args: { where: { id: string }; data: Record<string, unknown> }) =>
    args,
);
const queryRawUnsafe = mock(async () => claimedRows);
const executeRawUnsafe = mock(async () => 1);

mock.module("@/lib/prisma", () => ({
  prisma: {
    slackChannelPost: { update: updatePost },
    $queryRawUnsafe: queryRawUnsafe,
    $executeRawUnsafe: executeRawUnsafe,
  },
}));

const realSlackApi = await import("@/lib/slack-api");
// bun keeps a mocked module registered after mock.restore(); ?real loads a clean copy
const slackApiWithQuery: string = "@/lib/slack-api?real";
const cleanSlackApi = (await import(
  slackApiWithQuery
)) as typeof import("@/lib/slack-api");
const { SlackApiError } = realSlackApi;
const postMessage = mock(async () => {
  if (nextSendError) throw nextSendError;
  return "1.000";
});
mock.module("@/lib/slack-api", () => ({ ...realSlackApi, postMessage }));

const { drainChannelPostsBatch } =
  await import("@/lib/services/slack-channel.service");

function post(attempts: number): ClaimedPost {
  return { id: "p1", channelId: "C1", message: "hello", blocks: [], attempts };
}

beforeEach(() => {
  process.env.SLACK_BOT_TOKEN = "token";
  mock.clearAllMocks();
  claimedRows = [];
  nextSendError = null;
});

afterEach(() => {
  delete process.env.SLACK_BOT_TOKEN;
});

afterAll(() => {
  mock.restore();
  mock.module("@/lib/slack-api", () => ({ ...cleanSlackApi }));
});

describe("drainChannelPostsBatch", () => {
  it("requeues an unknown code until attempts run out", async () => {
    claimedRows = [post(1)];
    nextSendError = new SlackApiError(
      "chat.postMessage",
      "something_new",
      200,
      null,
    );
    const result = await drainChannelPostsBatch();
    expect(result.error).toBeUndefined();
    expect(updatePost).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { status: "QUEUED", errorCode: "something_new" },
    });
  });

  it("fails an unknown code on the last attempt", async () => {
    claimedRows = [post(3)];
    nextSendError = new SlackApiError(
      "chat.postMessage",
      "something_new",
      200,
      null,
    );
    const result = await drainChannelPostsBatch();
    expect(result.failed).toBe(1);
    expect(updatePost).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { status: "FAILED", errorCode: "something_new" },
    });
  });

  it("fails a post for a channel the app cannot reach without aborting the batch", async () => {
    claimedRows = [post(1)];
    nextSendError = new SlackApiError(
      "chat.postMessage",
      "channel_not_found",
      200,
      null,
    );
    const result = await drainChannelPostsBatch();
    expect(result.error).toBeUndefined();
    expect(result.failed).toBe(1);
    expect(updatePost).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { status: "FAILED", errorCode: "channel_not_found" },
    });
  });

  it("still aborts on a config failure and refunds the attempt", async () => {
    claimedRows = [post(1)];
    nextSendError = new SlackApiError(
      "chat.postMessage",
      "invalid_auth",
      200,
      null,
    );
    const result = await drainChannelPostsBatch();
    expect(result.error).toBe("invalid_auth");
    expect(updatePost).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: {
        status: "QUEUED",
        errorCode: "invalid_auth",
        attempts: { decrement: 1 },
      },
    });
  });
});
