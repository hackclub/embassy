import { beforeEach, describe, expect, it, mock } from "bun:test";
import * as nextServer from "next/server";

const sessionUser = { id: "user1", email: null as string | null };
const storedUser = { email: null as string | null, slackId: null as string | null };
const hackatimeSlack = { id: undefined as string | undefined };
const hackatimeEmails = { list: [] as string[] };
const ownProject = { found: null as { id: string } | null };
const linkUser = mock(async () => undefined);
const logLinkRejection = mock(async () => undefined);

mock.module("@/lib/org", () => ({ getCurrentUser: async () => sessionUser }));
mock.module("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: async () => storedUser },
    project: { findFirst: async () => ownProject.found }
  }
}));
mock.module("@/lib/rate-limit", () => ({
  rateLimit: async () => ({ allowed: true }),
  RATE_LIMITS: { auth: {} },
  createRateLimitResponse: () => new Response(null, { status: 429 })
}));
mock.module("@/lib/hackatime", () => ({
  exchangeCodeForToken: async () => ({ access_token: "token" }),
  fetchMe: async () => ({ id: 42, emails: hackatimeEmails.list, slack_id: hackatimeSlack.id }),
  getBaseUrl: () => "http://localhost",
  HackatimeAlreadyLinkedException: class extends Error {},
  linkUser,
  logLinkRejection,
  readBoundState: () => ({ state: "state1", userId: "user1" }),
  stateCookieName: () => "hackatimeState"
}));

const payFirstStamps = mock(async (_userId: string) => 0);
mock.module("@/lib/services/firstStamps.service", () => ({ payFirstStamps }));
mock.module("next/server", () => ({ ...nextServer, after: (task: () => unknown) => task() }));

const { GET } = await import("./route");

const landing = async () => {
  const request = new nextServer.NextRequest(
    "http://localhost/api/hackatime/callback?code=code1&state=state1",
    { headers: { cookie: "hackatimeState=bound" } }
  );
  const response = await GET(request);
  return new URL(response.headers.get("location") ?? "").searchParams;
};
const callback = async () => (await landing()).get("hackatime");

beforeEach(() => {
  linkUser.mockClear();
  sessionUser.email = null;
  storedUser.email = null;
  storedUser.slackId = null;
  hackatimeSlack.id = undefined;
  hackatimeEmails.list = [];
  ownProject.found = null;
});

describe("hackatime callback email check", () => {
  it("links when the stored email matches even though the session email is stale", async () => {
    sessionUser.email = "old@example.com";
    storedUser.email = "  New@Example.com";
    hackatimeEmails.list = ["other@example.com", "new@example.com"];
    expect(await callback()).toBe("linked");
    expect(linkUser).toHaveBeenCalledTimes(1);
  });

  it("rejects when no hackatime email matches the stored email", async () => {
    sessionUser.email = "new@example.com";
    storedUser.email = "old@example.com";
    hackatimeEmails.list = ["new@example.com"];
    expect(await callback()).toBe("email_mismatch");
    expect(linkUser).not.toHaveBeenCalled();
  });

  it("links on a matching slack id when the emails differ", async () => {
    storedUser.email = "school@example.com";
    storedUser.slackId = "U123";
    hackatimeEmails.list = ["personal@example.com"];
    hackatimeSlack.id = "U123";
    expect(await callback()).toBe("linked");
    expect(linkUser).toHaveBeenCalledTimes(1);
  });

  it("rejects when the slack ids differ and the emails differ", async () => {
    storedUser.email = "school@example.com";
    storedUser.slackId = "U123";
    hackatimeEmails.list = ["personal@example.com"];
    hackatimeSlack.id = "U999";
    expect(await callback()).toBe("email_mismatch");
    expect(linkUser).not.toHaveBeenCalled();
  });

  it("does not match two missing slack ids", async () => {
    storedUser.email = "school@example.com";
    hackatimeEmails.list = ["personal@example.com"];
    expect(await callback()).toBe("email_mismatch");
  });

  it("rejects when the account has no email", async () => {
    hackatimeEmails.list = ["new@example.com"];
    expect(await callback()).toBe("email_mismatch");
  });
});

describe("page after linking", () => {
  it("opens the new project form for someone without a project", async () => {
    storedUser.email = "maker@example.com";
    hackatimeEmails.list = ["maker@example.com"];
    expect((await landing()).get("ship")).toBe("1");
  });

  it("shows the projects of someone who has one", async () => {
    storedUser.email = "maker@example.com";
    hackatimeEmails.list = ["maker@example.com"];
    ownProject.found = { id: "project1" };
    expect((await landing()).has("ship")).toBe(false);
  });

  it("does not open the form when linking failed", async () => {
    expect((await landing()).has("ship")).toBe(false);
  });
});
