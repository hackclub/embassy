# Slack Consent DM Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send one Slack DM to every user with a linked Slack ID, offering a button to join the updates channel and a button to stop bot DMs, with a durable, resumable outbox and safe handling of people who are not on Slack.

**Architecture:** A Postgres outbox (`SlackOutreach`) is filled by an admin action and drained in batches of fifteen by a second admin action. Each send opens a DM and posts Block Kit buttons. Clicks arrive at a signed interactivity webhook that answers 200 immediately and does the work in `after()`. Consent is opt-out: `ALLOWED` by default, `DENIED` disables every bot DM including review results.

**Tech Stack:** Next.js 16.4.2 App Router, Bun, Prisma 7 with `@prisma/adapter-pg`, zod 4, Slack Web API, `node:crypto`.

**Spec:** `docs/superpowers/specs/2026-10-23-slack-consent-dm-design.md`

## Global Constraints

- Consent model: `ALLOWED` by default; `DENIED` stops all DMs, including review results.
- Two buttons only: `Join the channel` then `Stop DMs from Embassy`.
- Outside production, an empty `SLACK_OUTREACH_ALLOWED_SLACK_IDS` sends nothing. During development the allowlist holds only the developer's Slack ID, in the untracked `.env`.
- Never commit Slack user IDs, channel IDs, or the developer's ID. `.env.example` holds empty strings.
- Tests mock every Slack call. No test reads a real bot token or touches `slack.com`.
- One message per person, ever. The `SlackOutreach.userId` unique constraint is the guarantee.
- Style follows the surrounding code: 2-space indent, double quotes.
- No comments unless something would not make sense without one.
- Files stay under about 400 lines.
- `bun run check` does not exist in `package.json`; type-check with `bunx tsc --noEmit`.

---

### Task 1: Schema, migration, and environment

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_slack_outreach/migration.sql` (generated)
- Modify: `lib/env.ts:132-163` and `lib/env.ts:293-295`
- Modify: `.env.example:101-102`

**Interfaces:**
- Consumes: nothing.
- Produces: Prisma enums `SlackDmConsent`, `SlackOutreachStatus`, `SlackOutreachRunStatus`; models `SlackOutreach`, `SlackOutreachRun`; `User.slackDmConsent`, `slackDmConsentAt`, `slackDmConsentSource`, `slackChannelJoinedAt`, `slackUnreachableAt`, `slackUnreachableReason`, `slackOutreach`.

- [ ] **Step 1: Add the enums and User fields**

In `prisma/schema.prisma`, after `enum Role`:

```prisma
enum SlackDmConsent {
  ALLOWED
  DENIED
}

enum SlackOutreachStatus {
  QUEUED
  SENDING
  SENT
  FAILED
  UNREACHABLE
  SKIPPED
}

enum SlackOutreachRunStatus {
  RUNNING
  PAUSED
  DONE
  CANCELLED
}
```

In `model User`, after `role Role @default(PARTICIPANT)`:

```prisma
  slackDmConsent          SlackDmConsent @default(ALLOWED)
  slackDmConsentAt        DateTime?
  slackDmConsentSource    String?
  slackChannelJoinedAt    DateTime?
  slackUnreachableAt      DateTime?
  slackUnreachableReason  String?
```

In the relation block of `model User`, add:

```prisma
  slackOutreach SlackOutreach?
```

- [ ] **Step 2: Add the outbox models**

At the end of `prisma/schema.prisma`:

```prisma
model SlackOutreach {
  id            String               @id @default(cuid())
  userId        String               @unique
  runId         String?
  clientMsgId   String               @unique @default(uuid())
  status        SlackOutreachStatus  @default(QUEUED)
  attempts      Int                  @default(0)
  errorCode     String?
  messageTs     String?
  channelId     String?
  createdAt     DateTime             @default(now())
  lastAttemptAt DateTime?
  sentAt        DateTime?

  user User              @relation(fields: [userId], references: [id], onDelete: Cascade)
  run  SlackOutreachRun? @relation(fields: [runId], references: [id], onDelete: SetNull)

  @@index([runId, status])
  @@index([status, createdAt])
}

model SlackOutreachRun {
  id                String                  @id @default(cuid())
  startedByUserId   String
  status            SlackOutreachRunStatus  @default(RUNNING)
  cancelRequestedAt DateTime?
  createdAt         DateTime                @default(now())
  finishedAt        DateTime?

  outreaches SlackOutreach[]

  @@index([createdAt])
}
```

- [ ] **Step 3: Generate the migration and client**

Run:

```bash
cd /home/cloudglides/embassy
bunx prisma migrate dev --name slack_outreach
bunx prisma generate
```

Expected: a new migration directory and `generated/prisma` regenerated without errors.

- [ ] **Step 4: Add the environment variables**

In `lib/env.ts`, inside `envSchema` next to `SLACK_BOT_TOKEN`:

```ts
  FEATURE_SLACK_OUTREACH: z.string().default("false"),
  SLACK_SIGNING_SECRET: externalCredential("SLACK_SIGNING_SECRET").optional(),
  SLACK_UPDATES_CHANNEL_ID: z.string().optional(),
  SLACK_OUTREACH_ALLOWED_SLACK_IDS: z.string().optional(),
```

In `validateEnv`, after the existing `FEATURE_SLACK` check:

```ts
  if (flagOn(process.env.FEATURE_SLACK_OUTREACH)) {
    for (const key of [
      "SLACK_BOT_TOKEN",
      "SLACK_SIGNING_SECRET",
      "SLACK_UPDATES_CHANNEL_ID",
    ] as const) {
      if (!(process.env[key] ?? "").trim()) {
        issues.push(`FEATURE_SLACK_OUTREACH=true but ${key} is missing.`);
      }
    }
    if (!isProduction && !(process.env.SLACK_OUTREACH_ALLOWED_SLACK_IDS ?? "").trim()) {
      warnings.push(
        "FEATURE_SLACK_OUTREACH=true without SLACK_OUTREACH_ALLOWED_SLACK_IDS outside production: no DMs will be sent.",
      );
    }
  }
```

- [ ] **Step 5: Document the variables**

In `.env.example`, after the existing `SLACK_BOT_TOKEN=""` line:

```bash
# Slack updates consent DM. Independent of FEATURE_SLACK. Needs a bot token
# with chat:write, im:write and channels:manage (public channel), the app's
# signing secret, and the channel to invite people to. Blank values keep the
# feature off. SLACK_OUTREACH_ALLOWED_SLACK_IDS restricts who can receive a
# DM; outside production an empty list sends nothing.
FEATURE_SLACK_OUTREACH="false"
SLACK_SIGNING_SECRET=""
SLACK_UPDATES_CHANNEL_ID=""
SLACK_OUTREACH_ALLOWED_SLACK_IDS=""
```

- [ ] **Step 6: Verify**

Run:

```bash
bunx tsc --noEmit
```

Expected: no errors from the generated client.

- [ ] **Step 7: Commit**

```bash
git add prisma/schema.prisma prisma/migrations lib/env.ts .env.example
git commit -m "feat(schema): add slack outreach outbox and consent fields"
```

---

### Task 2: Slack transport and error classification

**Files:**
- Create: `lib/slack-api.ts`
- Test: `lib/slack-api.test.ts`

**Interfaces:**
- Consumes: `SlackMessage` from `@/lib/slack`.
- Produces:
  - `type SlackFailureClass = "permanent" | "transient" | "config"`
  - `class SlackApiError extends Error` with `method`, `code`, `status`, `retryAfterSeconds`, `failureClass`
  - `classifySlackError(code: string, status?: number): SlackFailureClass`
  - `callSlack(token: string, method: string, body: Record<string, unknown>): Promise<Record<string, unknown>>`
  - `openDm(token: string, slackId: string): Promise<string>`
  - `postDm(token: string, channelId: string, message: SlackMessage, clientMsgId: string): Promise<string>`
  - `updateDm(token: string, channelId: string, messageTs: string, message: SlackMessage): Promise<void>`
  - `inviteToChannel(token: string, channelId: string, slackId: string): Promise<void>`

- [ ] **Step 1: Write the failing test**

Create `lib/slack-api.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import { classifySlackError, SlackApiError } from "@/lib/slack-api";

describe("classifySlackError", () => {
  it("treats missing users and bots as permanent", () => {
    for (const code of [
      "user_not_found",
      "users_not_found",
      "user_disabled",
      "user_not_visible",
      "cannot_dm_bot",
      "invalid_users",
      "cannot_dm_self",
    ]) {
      expect(classifySlackError(code)).toBe("permanent");
    }
  });

  it("treats rate limits and server errors as transient", () => {
    expect(classifySlackError("ratelimited")).toBe("transient");
    expect(classifySlackError("rate_limited")).toBe("transient");
    expect(classifySlackError("internal_error")).toBe("transient");
    expect(classifySlackError("anything", 429)).toBe("transient");
    expect(classifySlackError("anything", 503)).toBe("transient");
  });

  it("treats auth, scopes, and unknown codes as config", () => {
    for (const code of [
      "invalid_auth",
      "not_authed",
      "token_revoked",
      "token_expired",
      "not_allowed_token_type",
      "missing_scope",
      "something_new",
    ]) {
      expect(classifySlackError(code)).toBe("config");
    }
  });

  it("exposes the class from the error", () => {
    const error = new SlackApiError("conversations.open", "user_not_found", 200, null);
    expect(error.failureClass).toBe("permanent");
    expect(error.message).toBe("slack_conversations.open_user_not_found");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
bun test lib/slack-api.test.ts
```

Expected: FAIL resolving `@/lib/slack-api`.

- [ ] **Step 3: Write the transport**

Create `lib/slack-api.ts`:

```ts
import type { SlackMessage } from "@/lib/slack";

const slackApiBase = "https://slack.com/api";
const requestTimeoutMs = 5000;
const maxRetryAfterSeconds = 30;

export type SlackFailureClass = "permanent" | "transient" | "config";

const permanentCodes = new Set([
  "user_not_found",
  "users_not_found",
  "user_disabled",
  "user_not_visible",
  "cannot_dm_bot",
  "invalid_users",
  "cannot_dm_self",
]);

const transientCodes = new Set([
  "ratelimited",
  "rate_limited",
  "internal_error",
  "fatal_error",
  "service_unavailable",
  "request_timeout",
]);

export function classifySlackError(code: string, status = 200): SlackFailureClass {
  if (status === 429 || status >= 500 || transientCodes.has(code)) return "transient";
  if (permanentCodes.has(code)) return "permanent";
  return "config";
}

export class SlackApiError extends Error {
  readonly method: string;
  readonly code: string;
  readonly status: number;
  readonly retryAfterSeconds: number | null;

  constructor(
    method: string,
    code: string,
    status: number,
    retryAfterSeconds: number | null,
  ) {
    super(`slack_${method}_${code}`);
    this.name = "SlackApiError";
    this.method = method;
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  get failureClass(): SlackFailureClass {
    return classifySlackError(this.code, this.status);
  }
}

function retryAfterOf(response: Response): number | null {
  const header = response.headers.get("retry-after");
  if (!header) return null;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(seconds, maxRetryAfterSeconds);
}

export async function callSlack(
  token: string,
  method: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${slackApiBase}/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(requestTimeoutMs),
  });

  const retryAfter = retryAfterOf(response);
  if (!response.ok) {
    throw new SlackApiError(method, `http_${response.status}`, response.status, retryAfter);
  }

  const payload = (await response.json()) as Record<string, unknown>;
  if (payload.ok !== true) {
    throw new SlackApiError(
      method,
      String(payload.error ?? "unknown_error"),
      response.status,
      retryAfter,
    );
  }
  return payload;
}

export async function openDm(token: string, slackId: string): Promise<string> {
  const opened = await callSlack(token, "conversations.open", { users: slackId });
  const channel = (opened.channel as { id?: unknown } | undefined)?.id;
  if (typeof channel !== "string" || !channel) {
    throw new SlackApiError("conversations.open", "no_channel", 200, null);
  }
  return channel;
}

export async function postDm(
  token: string,
  channelId: string,
  message: SlackMessage,
  clientMsgId: string,
): Promise<string> {
  const posted = await callSlack(token, "chat.postMessage", {
    channel: channelId,
    text: message.text,
    blocks: message.blocks,
    unfurl_links: false,
    unfurl_media: false,
    client_msg_id: clientMsgId,
  });
  const ts = posted.ts;
  if (typeof ts !== "string" || !ts) {
    throw new SlackApiError("chat.postMessage", "no_ts", 200, null);
  }
  return ts;
}

export async function updateDm(
  token: string,
  channelId: string,
  messageTs: string,
  message: SlackMessage,
): Promise<void> {
  await callSlack(token, "chat.update", {
    channel: channelId,
    ts: messageTs,
    text: message.text,
    blocks: message.blocks,
  });
}

export async function inviteToChannel(
  token: string,
  channelId: string,
  slackId: string,
): Promise<void> {
  await callSlack(token, "conversations.invite", { channel: channelId, users: slackId });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run:

```bash
bun test lib/slack-api.test.ts
```

Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/slack-api.ts lib/slack-api.test.ts
git commit -m "feat(slack): add transport and error classification"
```

---

### Task 3: Message builders, allowlist, and sending

**Files:**
- Create: `lib/slack-outreach.ts`
- Test: `lib/slack-outreach.test.ts`

**Interfaces:**
- Consumes: `openDm`, `postDm`, `SlackApiError` from `@/lib/slack-api`; `SlackMessage` from `@/lib/slack`.
- Produces:
  - `outreachJoinAction`, `outreachDenyAction`, `outreachAllowAction` (string constants)
  - `isSlackOutreachEnabled(): boolean`
  - `outreachAllowlist(raw?: string): string[]`
  - `outreachAllowed(slackId: string, nodeEnv?: string, allowlist?: string[]): boolean`
  - `buildConsentDm(outreachId: string): SlackMessage`
  - `buildJoinedDm(outreachId: string): SlackMessage`
  - `buildJoinFailedDm(joinUrl: string, outreachId: string): SlackMessage`
  - `buildDeniedDm(outreachId: string): SlackMessage`
  - `buildAllowedDm(outreachId: string): SlackMessage`
  - `type SlackSendOutcome = { ok: true; channelId: string; messageTs: string } | { ok: false; failureClass: SlackFailureClass; code: string }`
  - `sendOutreachDm(input: { slackId: string; outreachId: string; clientMsgId: string }): Promise<SlackSendOutcome>`

- [ ] **Step 1: Write the failing test**

Create `lib/slack-outreach.test.ts`:

```ts
import { describe, expect, it } from "bun:test";
import {
  buildAllowedDm,
  buildConsentDm,
  buildDeniedDm,
  buildJoinedDm,
  buildJoinFailedDm,
  outreachAllowed,
  outreachAllowlist,
  outreachDenyAction,
  outreachJoinAction,
} from "@/lib/slack-outreach";

describe("consent DM", () => {
  it("has exactly the two buttons in the agreed order", () => {
    const message = buildConsentDm("outreach_1");
    const actions = message.blocks.find((block) => block.type === "actions");
    const elements = actions?.elements as Array<Record<string, unknown>>;
    expect(elements.map((element) => element.action_id)).toEqual([
      outreachJoinAction,
      outreachDenyAction,
    ]);
    expect(elements.map((element) => (element.text as { text: string }).text)).toEqual([
      "Join the channel",
      "Stop DMs from Embassy",
    ]);
    expect(elements.every((element) => element.value === "outreach_1")).toBe(true);
  });

  it("includes no user data and no names", () => {
    expect(buildConsentDm("x").text).not.toMatch(/@|<|>/);
  });

  it("keeps an opt-out button with the outreach id after joining", () => {
    const actions = buildJoinedDm("or_1").blocks.find((block) => block.type === "actions");
    const element = (actions?.elements as Array<{ action_id: string; value: string }>)[0];
    expect(element.action_id).toBe(outreachDenyAction);
    expect(element.value).toBe("or_1");
  });

  it("offers the channel link when an invite fails", () => {
    const message = buildJoinFailedDm(
      "https://slack.com/app_redirect?channel=C123",
      "or_1",
    );
    expect(message.blocks[0].text).toMatchObject({
      text: expect.stringContaining("https://slack.com/app_redirect?channel=C123"),
    });
  });

  it("explains that opting out also stops review DMs", () => {
    expect(buildDeniedDm("or_1").text).toContain("review results");
    expect(buildAllowedDm("or_1").text).toContain("back on");
  });
});

describe("allowlist", () => {
  it("parses and trims a comma separated list", () => {
    expect(outreachAllowlist(" U1, ,U2 ")).toEqual(["U1", "U2"]);
  });

  it("blocks everyone in development when the list is empty", () => {
    expect(outreachAllowed("U1", "development", [])).toBe(false);
  });

  it("allows only listed people in development", () => {
    expect(outreachAllowed("U1", "development", ["U1"])).toBe(true);
    expect(outreachAllowed("U2", "development", ["U1"])).toBe(false);
  });

  it("allows everyone in production when the list is empty", () => {
    expect(outreachAllowed("U1", "production", [])).toBe(true);
    expect(outreachAllowed("U2", "production", ["U1"])).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
bun test lib/slack-outreach.test.ts
```

Expected: FAIL resolving `@/lib/slack-outreach`.

- [ ] **Step 3: Write the module**

Create `lib/slack-outreach.ts`:

```ts
import type { SlackMessage } from "@/lib/slack";
import { openDm, postDm, SlackApiError, type SlackFailureClass } from "@/lib/slack-api";

export const outreachJoinAction = "outreach_join_channel";
export const outreachDenyAction = "outreach_deny";
export const outreachAllowAction = "outreach_allow";

function flagOn(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

export function isSlackOutreachEnabled(): boolean {
  return (
    flagOn(process.env.FEATURE_SLACK_OUTREACH) &&
    Boolean(process.env.SLACK_BOT_TOKEN?.trim())
  );
}

export function outreachAllowlist(
  raw: string = process.env.SLACK_OUTREACH_ALLOWED_SLACK_IDS ?? "",
): string[] {
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

export function outreachAllowed(
  slackId: string,
  nodeEnv: string = process.env.NODE_ENV ?? "development",
  allowlist: string[] = outreachAllowlist(),
): boolean {
  if (nodeEnv === "production") {
    return allowlist.length === 0 || allowlist.includes(slackId);
  }
  return allowlist.includes(slackId);
}

function section(text: string) {
  return { type: "section", text: { type: "mrkdwn", text } };
}

function button(
  actionId: string,
  label: string,
  value: string,
  style: "primary" | "danger",
) {
  return {
    type: "button",
    action_id: actionId,
    style,
    text: { type: "plain_text", text: label },
    value,
  };
}

export function buildConsentDm(outreachId: string): SlackMessage {
  const text =
    "Hey — it's the Embassy team. We've started a channel for updates, and we'll sometimes DM you things worth a look: deadlines, new features, that kind of thing. You can stop DMs any time.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [
          button(outreachJoinAction, "Join the channel", outreachId, "primary"),
          button(outreachDenyAction, "Stop DMs from Embassy", outreachId, "danger"),
        ],
      },
    ],
  };
}

export function buildJoinedDm(outreachId: string): SlackMessage {
  const text =
    "You're in the channel. Updates land there first. DMs stay on unless you stop them.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [button(outreachDenyAction, "Stop DMs from Embassy", outreachId, "danger")],
      },
    ],
  };
}

export function buildJoinFailedDm(joinUrl: string, outreachId: string): SlackMessage {
  const text = `I couldn't add you to the channel automatically. <${joinUrl}|Join it here> instead.`;
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [button(outreachDenyAction, "Stop DMs from Embassy", outreachId, "danger")],
      },
    ],
  };
}

export function buildDeniedDm(outreachId: string): SlackMessage {
  const text =
    "Done — no more DMs from Embassy, including project review results. Those will show on your dashboard instead.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [button(outreachAllowAction, "Turn DMs back on", outreachId, "primary")],
      },
    ],
  };
}

export function buildAllowedDm(outreachId: string): SlackMessage {
  const text = "Okay — DMs are back on. You can stop them again any time.";
  return {
    text,
    blocks: [
      section(text),
      {
        type: "actions",
        elements: [button(outreachDenyAction, "Stop DMs from Embassy", outreachId, "danger")],
      },
    ],
  };
}

export type SlackSendOutcome =
  | { ok: true; channelId: string; messageTs: string }
  | { ok: false; failureClass: SlackFailureClass; code: string };

export async function sendOutreachDm(input: {
  slackId: string;
  outreachId: string;
  clientMsgId: string;
}): Promise<SlackSendOutcome> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!token) {
    return { ok: false, failureClass: "config", code: "missing_token" };
  }
  try {
    const channelId = await openDm(token, input.slackId);
    const messageTs = await postDm(
      token,
      channelId,
      buildConsentDm(input.outreachId),
      input.clientMsgId,
    );
    return { ok: true, channelId, messageTs };
  } catch (error) {
    if (error instanceof SlackApiError) {
      return { ok: false, failureClass: error.failureClass, code: error.code };
    }
    return { ok: false, failureClass: "transient", code: "network_error" };
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run:

```bash
bun test lib/slack-outreach.test.ts
```

Expected: PASS, 9 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/slack-outreach.ts lib/slack-outreach.test.ts
git commit -m "feat(slack): add outreach message builders and allowlist"
```

---

### Task 4: Signature verification, parsing, and click handling

**Files:**
- Create: `lib/slack-interactivity.ts`
- Create: `lib/services/slack-consent.service.ts`
- Test: `lib/slack-interactivity.test.ts`

**Interfaces:**
- Consumes: `SlackApiError`, `inviteToChannel`, `updateDm`; `setSlackConsent`; message builders from `@/lib/slack-outreach`; `prisma`; `auditLogSafe`.
- Produces:
  - `type SlackBlockAction = { userId: string; actionId: string; value: string; responseUrl: string; channelId?: string; messageTs?: string }`
  - `verifySlackSignature(input: { secret: string; timestamp: string; signature: string; body: string; now?: number }): boolean`
  - `parseBlockActions(body: string): SlackBlockAction | null`
  - `handleBlockAction(action: SlackBlockAction): Promise<void>`
  - `setSlackConsent(userId: string, consent: "ALLOWED" | "DENIED", source: string): Promise<void>`

- [ ] **Step 1: Write the failing test**

Create `lib/slack-interactivity.test.ts`:

```ts
import { beforeEach, describe, expect, it, mock } from "bun:test";
import { createHmac } from "node:crypto";

const outreach = {
  id: "or_1",
  userId: "user_1",
  channelId: "D1",
  messageTs: "111.222",
  user: { slackId: "U1", slackDmConsent: "ALLOWED" },
};

const findUniqueOutreach = mock(async () => outreach);
const updateOutreach = mock(async () => ({}));
const findUniqueUser = mock(async () => ({ slackDmConsent: "ALLOWED" }));
const updateUser = mock(async () => ({}));
const inviteToChannel = mock(async () => undefined);
const auditLogSafe = mock(async () => undefined);
const fetchMock = mock(async () => new Response("", { status: 200 }));

mock.module("@/lib/prisma", () => ({
  prisma: {
    slackOutreach: { findUnique: findUniqueOutreach, update: updateOutreach },
    user: { findUnique: findUniqueUser, update: updateUser },
  },
}));
mock.module("@/lib/slack-api", () => ({
  SlackApiError: class SlackApiError extends Error {
    method: string;
    code: string;
    status: number;
    retryAfterSeconds: number | null;
    constructor(method: string, code: string) {
      super(code);
      this.method = method;
      this.code = code;
      this.status = 200;
      this.retryAfterSeconds = null;
    }
    get failureClass() {
      return this.code === "user_not_found" ? "permanent" : "config";
    }
  },
  inviteToChannel,
  updateDm: mock(async () => undefined),
}));
mock.module("@/lib/audit", () => ({ auditLogSafe }));

const {
  handleBlockAction,
  parseBlockActions,
  verifySlackSignature,
} = await import("@/lib/slack-interactivity");

function sign(secret: string, timestamp: string, body: string): string {
  return (
    "v0=" + createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")
  );
}

describe("verifySlackSignature", () => {
  const secret = "shhh";
  const timestamp = "1700000000";
  const body = "payload=%7B%7D";

  it("accepts a correct signature", () => {
    expect(
      verifySlackSignature({
        secret,
        timestamp,
        signature: sign(secret, timestamp, body),
        body,
        now: 1700000000_000,
      }),
    ).toBe(true);
  });

  it("rejects a wrong secret", () => {
    expect(
      verifySlackSignature({
        secret: "other",
        timestamp,
        signature: sign(secret, timestamp, body),
        body,
        now: 1700000000_000,
      }),
    ).toBe(false);
  });

  it("rejects a tampered body", () => {
    expect(
      verifySlackSignature({
        secret,
        timestamp,
        signature: sign(secret, timestamp, body),
        body: body + "x",
        now: 1700000000_000,
      }),
    ).toBe(false);
  });

  it("rejects a stale timestamp", () => {
    expect(
      verifySlackSignature({
        secret,
        timestamp,
        signature: sign(secret, timestamp, body),
        body,
        now: 1700000000_000 + 6 * 60 * 1000,
      }),
    ).toBe(false);
  });

  it("rejects a missing signature", () => {
    expect(
      verifySlackSignature({ secret, timestamp, signature: "", body, now: 1700000000_000 }),
    ).toBe(false);
  });
});

describe("parseBlockActions", () => {
  it("parses the first action and its context", () => {
    const payload = {
      type: "block_actions",
      user: { id: "U1" },
      actions: [{ action_id: "outreach_deny", value: "or_1" }],
      response_url: "https://hooks.slack.com/actions/1",
      container: { channel_id: "D1" },
      message: { ts: "111.222" },
    };
    const body = new URLSearchParams({ payload: JSON.stringify(payload) }).toString();
    expect(parseBlockActions(body)).toEqual({
      userId: "U1",
      actionId: "outreach_deny",
      value: "or_1",
      responseUrl: "https://hooks.slack.com/actions/1",
      channelId: "D1",
      messageTs: "111.222",
    });
  });

  it("returns null for another payload type", () => {
    const body = new URLSearchParams({
      payload: JSON.stringify({ type: "view_submission", user: { id: "U1" } }),
    }).toString();
    expect(parseBlockActions(body)).toBeNull();
  });

  it("returns null for malformed JSON", () => {
    expect(parseBlockActions("payload=nope")).toBeNull();
  });
});

describe("handleBlockAction", () => {
  beforeEach(() => {
    process.env.SLACK_BOT_TOKEN = "token";
    process.env.FEATURE_SLACK_OUTREACH = "true";
    process.env.SLACK_UPDATES_CHANNEL_ID = "C1";
    findUniqueOutreach.mockClear();
    updateUser.mockClear();
    inviteToChannel.mockClear();
    fetchMock.mockClear();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    findUniqueOutreach.mockImplementation(async () => outreach);
  });

  const base = {
    value: "or_1",
    responseUrl: "https://hooks.slack.com/actions/1",
    channelId: "D1",
    messageTs: "111.222",
  };

  it("ignores a click from a different Slack user", async () => {
    await handleBlockAction({ ...base, userId: "U2", actionId: "outreach_deny" });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("denies consent", async () => {
    await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_deny" });
    expect(updateUser).toHaveBeenCalledWith({
      where: { id: "user_1" },
      data: expect.objectContaining({ slackDmConsent: "DENIED", slackDmConsentSource: "dm" }),
    });
    expect(fetchMock).toHaveBeenCalled();
  });

  it("invites and records the join", async () => {
    await handleBlockAction({ ...base, userId: "U1", actionId: "outreach_join_channel" });
    expect(inviteToChannel).toHaveBeenCalledWith("token", "C1", "U1");
    expect(updateUser).toHaveBeenCalledWith({
      where: { id: "user_1" },
      data: { slackChannelJoinedAt: expect.any(Date) },
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
bun test lib/slack-interactivity.test.ts
```

Expected: FAIL resolving `@/lib/slack-interactivity`.

- [ ] **Step 3: Write the consent service**

Create `lib/services/slack-consent.service.ts`:

```ts
import { prisma } from "@/lib/prisma";
import { auditLogSafe } from "@/lib/audit";

export async function setSlackConsent(
  userId: string,
  consent: "ALLOWED" | "DENIED",
  source: string,
): Promise<void> {
  const before = await prisma.user.findUnique({
    where: { id: userId },
    select: { slackDmConsent: true },
  });

  await prisma.user.update({
    where: { id: userId },
    data: {
      slackDmConsent: consent,
      slackDmConsentAt: new Date(),
      slackDmConsentSource: source,
    },
  });

  await auditLogSafe({
    entityType: "User",
    entityId: userId,
    action: "SLACK_DM_CONSENT_CHANGED",
    actor: userId,
    actorType: "RECIPIENT",
    beforeValue: { consent: before?.slackDmConsent ?? null },
    afterValue: { consent, source },
    description: `Slack DM consent set to ${consent} via ${source}`,
  });
}
```

- [ ] **Step 4: Write the interactivity module**

Create `lib/slack-interactivity.ts`:

```ts
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { SlackApiError, inviteToChannel, updateDm } from "@/lib/slack-api";
import {
  buildAllowedDm,
  buildDeniedDm,
  buildJoinFailedDm,
  buildJoinedDm,
  outreachAllowAction,
  outreachDenyAction,
  outreachJoinAction,
} from "@/lib/slack-outreach";
import { setSlackConsent } from "@/lib/services/slack-consent.service";
import type { SlackMessage } from "@/lib/slack";

const interactivityLog = createLogger({ component: "slack-interactivity" });
const maxClockSkewMs = 5 * 60 * 1000;

export interface SlackBlockAction {
  userId: string;
  actionId: string;
  value: string;
  responseUrl: string;
  channelId?: string;
  messageTs?: string;
}

export function verifySlackSignature(input: {
  secret: string;
  timestamp: string;
  signature: string;
  body: string;
  now?: number;
}): boolean {
  if (!input.secret || !input.signature || !/^\d+$/.test(input.timestamp)) return false;
  const now = input.now ?? Date.now();
  const sentAt = Number(input.timestamp) * 1000;
  if (!Number.isFinite(sentAt) || Math.abs(now - sentAt) > maxClockSkewMs) return false;

  const expected = createHmac("sha256", input.secret)
    .update(`v0:${input.timestamp}:${input.body}`)
    .digest();
  const provided = input.signature.startsWith("v0=")
    ? input.signature.slice(3)
    : input.signature;
  if (!/^[0-9a-f]+$/i.test(provided)) return false;
  const providedBytes = Buffer.from(provided, "hex");
  if (providedBytes.length !== expected.length) return false;
  return timingSafeEqual(providedBytes, expected);
}

const payloadSchema = z.object({
  type: z.literal("block_actions"),
  user: z.object({ id: z.string().min(1) }),
  actions: z
    .array(
      z.object({
        action_id: z.string().min(1),
        value: z.string().optional(),
      }),
    )
    .min(1),
  response_url: z.string().url(),
  container: z.object({ channel_id: z.string().optional() }).optional(),
  message: z.object({ ts: z.string().optional() }).optional(),
});

export function parseBlockActions(body: string): SlackBlockAction | null {
  const encoded = new URLSearchParams(body).get("payload");
  if (!encoded) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(encoded);
  } catch {
    return null;
  }

  const result = payloadSchema.safeParse(parsed);
  if (!result.success) return null;
  const payload = result.data;
  const action = payload.actions[0];

  return {
    userId: payload.user.id,
    actionId: action.action_id,
    value: action.value ?? "",
    responseUrl: payload.response_url,
    channelId: payload.container?.channel_id,
    messageTs: payload.message?.ts,
  };
}

async function replaceMessage(
  action: SlackBlockAction,
  message: SlackMessage,
  stored: { channelId: string | null; messageTs: string | null },
): Promise<void> {
  try {
    const response = await fetch(action.responseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ replace_original: true, ...message }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) return;
  } catch {
    // the response_url can expire, so fall through to chat.update
  }

  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!token || !stored.channelId || !stored.messageTs) return;
  try {
    await updateDm(token, stored.channelId, stored.messageTs, message);
  } catch (error) {
    interactivityLog.error(
      { err: error instanceof Error ? error.message : String(error) },
      "could not replace the outreach message",
    );
  }
}

async function markUnreachable(userId: string, code: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { slackUnreachableAt: new Date(), slackUnreachableReason: code },
  });
}

export async function handleBlockAction(action: SlackBlockAction): Promise<void> {
  if (!action.value) return;

  const outreach = await prisma.slackOutreach.findUnique({
    where: { id: action.value },
    select: {
      id: true,
      userId: true,
      channelId: true,
      messageTs: true,
      user: { select: { slackId: true } },
    },
  });
  if (!outreach || outreach.user.slackId !== action.userId) {
    interactivityLog.warn(
      { actionId: action.actionId },
      "ignoring a Slack action that does not match the outreach recipient",
    );
    return;
  }

  const token = process.env.SLACK_BOT_TOKEN?.trim();
  const channelId = process.env.SLACK_UPDATES_CHANNEL_ID?.trim();

  if (action.actionId === outreachJoinAction) {
    if (!token || !channelId) {
      await replaceMessage(
        action,
        buildJoinFailedDm("https://slack.com/app_redirect", outreach.id),
        outreach,
      );
      return;
    }
    try {
      await inviteToChannel(token, channelId, action.userId);
    } catch (error) {
      if (!(error instanceof SlackApiError && error.code === "already_in_channel")) {
        if (error instanceof SlackApiError && error.failureClass === "permanent") {
          await markUnreachable(outreach.userId, error.code);
        }
        const joinUrl = `https://slack.com/app_redirect?channel=${encodeURIComponent(channelId)}`;
        await replaceMessage(action, buildJoinFailedDm(joinUrl, outreach.id), outreach);
        return;
      }
    }
    await prisma.user.update({
      where: { id: outreach.userId },
      data: { slackChannelJoinedAt: new Date() },
    });
    await replaceMessage(action, buildJoinedDm(outreach.id), outreach);
    return;
  }

  if (action.actionId === outreachDenyAction) {
    await setSlackConsent(outreach.userId, "DENIED", "dm");
    await replaceMessage(action, buildDeniedDm(outreach.id), outreach);
    return;
  }

  if (action.actionId === outreachAllowAction) {
    await setSlackConsent(outreach.userId, "ALLOWED", "dm");
    await replaceMessage(action, buildAllowedDm(outreach.id), outreach);
  }
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run:

```bash
bun test lib/slack-interactivity.test.ts
```

Expected: PASS, 11 tests.

- [ ] **Step 6: Commit**

```bash
git add lib/slack-interactivity.ts lib/slack-interactivity.test.ts lib/services/slack-consent.service.ts
git commit -m "feat(slack): verify interactivity signatures and handle button clicks"
```

---

### Task 5: Interactivity route

**Files:**
- Create: `app/api/webhooks/slack/interactivity/route.ts`
- Test: `app/api/webhooks/slack/interactivity/route.test.ts`

**Interfaces:**
- Consumes: `readBodyWithLimit`, `BodyTooLargeError`; `verifySlackSignature`, `parseBlockActions`, `handleBlockAction`; `isSlackOutreachEnabled`.
- Produces: `POST(request: Request): Promise<Response>`.

- [ ] **Step 1: Write the failing test**

Create `app/api/webhooks/slack/interactivity/route.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { createHmac } from "node:crypto";

const handleBlockAction = mock(async () => undefined);
mock.module("@/lib/slack-interactivity", () => ({
  verifySlackSignature: (input: {
    secret: string;
    timestamp: string;
    signature: string;
    body: string;
  }) => {
    const expected =
      "v0=" +
      createHmac("sha256", input.secret)
        .update(`v0:${input.timestamp}:${input.body}`)
        .digest("hex");
    return expected === input.signature;
  },
  parseBlockActions: () => ({
    userId: "U1",
    actionId: "outreach_deny",
    value: "or_1",
    responseUrl: "https://hooks.slack.com/actions/1",
  }),
  handleBlockAction,
}));

mock.module("next/server", () => ({
  after: (work: () => unknown) => {
    void work();
  },
}));

const { POST } = await import("@/app/api/webhooks/slack/interactivity/route");

const secret = "shhh";

function request(body: string, timestamp: string, signature: string): Request {
  return new Request("http://localhost/api/webhooks/slack/interactivity", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-slack-timestamp": timestamp,
      "x-slack-signature": signature,
    },
    body,
  });
}

describe("slack interactivity route", () => {
  beforeEach(() => {
    process.env.FEATURE_SLACK_OUTREACH = "true";
    process.env.SLACK_BOT_TOKEN = "token";
    process.env.SLACK_SIGNING_SECRET = secret;
    handleBlockAction.mockClear();
  });

  afterEach(() => {
    delete process.env.FEATURE_SLACK_OUTREACH;
    delete process.env.SLACK_SIGNING_SECRET;
  });

  it("returns 503 when the feature is off", async () => {
    process.env.FEATURE_SLACK_OUTREACH = "false";
    const response = await POST(request("payload=%7B%7D", "1", "v0=00"));
    expect(response.status).toBe(503);
  });

  it("rejects a bad signature", async () => {
    const body = "payload=%7B%7D";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await POST(request(body, timestamp, "v0=deadbeef"));
    expect(response.status).toBe(401);
    expect(handleBlockAction).not.toHaveBeenCalled();
  });

  it("answers 200 for a valid signature", async () => {
    const body = "payload=%7B%7D";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature =
      "v0=" +
      createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");
    const response = await POST(request(body, timestamp, signature));
    expect(response.status).toBe(200);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
bun test app/api/webhooks/slack/interactivity/route.test.ts
```

Expected: FAIL resolving the route module.

- [ ] **Step 3: Write the route**

Create `app/api/webhooks/slack/interactivity/route.ts`:

```ts
import { after } from "next/server";
import { BodyTooLargeError, readBodyWithLimit } from "@/lib/http";
import { createLogger } from "@/lib/logger";
import {
  handleBlockAction,
  parseBlockActions,
  verifySlackSignature,
} from "@/lib/slack-interactivity";
import { isSlackOutreachEnabled } from "@/lib/slack-outreach";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maxBodyBytes = 100 * 1024;
const interactivityLog = createLogger({ component: "slack-interactivity-route" });

export async function POST(request: Request): Promise<Response> {
  if (!isSlackOutreachEnabled()) return new Response(null, { status: 503 });

  const secret = process.env.SLACK_SIGNING_SECRET?.trim();
  if (!secret) return new Response(null, { status: 503 });

  let raw: Uint8Array;
  try {
    raw = await readBodyWithLimit(request, maxBodyBytes);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return new Response(null, { status: 413 });
    throw error;
  }

  const body = new TextDecoder().decode(raw);
  const timestamp = request.headers.get("x-slack-timestamp") ?? "";
  const signature = request.headers.get("x-slack-signature") ?? "";

  if (!verifySlackSignature({ secret, timestamp, signature, body })) {
    return new Response(null, { status: 401 });
  }

  const action = parseBlockActions(body);
  if (action) {
    after(async () => {
      try {
        await handleBlockAction(action);
      } catch (error) {
        interactivityLog.error(
          { err: error instanceof Error ? error.message : String(error) },
          "handling a Slack action failed",
        );
      }
    });
  }

  return new Response(null, { status: 200 });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run:

```bash
bun test app/api/webhooks/slack/interactivity/route.test.ts
```

Expected: PASS, 3 tests.

- [ ] **Step 5: Check route conventions**

Run:

```bash
bun test tests/api-auth-coverage.test.ts
```

Expected: PASS. The route contains `timingSafeEqual` through `lib/slack-interactivity.ts`? No, the marker check reads the route source, which does not include `timingSafeEqual`. Add the route to `KNOWN_PUBLIC` in `tests/api-auth-coverage.test.ts` instead:

```ts
  "webhooks/slack/interactivity":
    "Slack signs every request with SLACK_SIGNING_SECRET; lib/slack-interactivity.ts verifies the HMAC and rejects timestamps older than five minutes before any work runs",
```

Re-run the test after the edit.

- [ ] **Step 6: Commit**

```bash
git add app/api/webhooks/slack/interactivity/route.ts app/api/webhooks/slack/interactivity/route.test.ts tests/api-auth-coverage.test.ts
git commit -m "feat(slack): add signed interactivity webhook"
```

---

### Task 6: Queue, batch, and cancel actions

**Files:**
- Create: `app/actions/slack-outreach.ts`
- Test: `app/actions/slack-outreach.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `auditLog`, `isSlackOutreachEnabled`, `outreachAllowed`, `sendOutreachDm`.
- Produces:
  - `type QueueOutreachResult = { error?: string; queued?: number; skipped?: number }`
  - `type RunOutreachBatchResult = { error?: string; sent?: number; failed?: number; unreachable?: number; skipped?: number; remaining?: number }`
  - `queueSlackOutreachAction(): Promise<QueueOutreachResult>`
  - `runSlackOutreachBatchAction(): Promise<RunOutreachBatchResult>`
  - `cancelSlackOutreachAction(): Promise<{ ok: true } | { error: string }>`

- [ ] **Step 1: Write the failing test**

Create `app/actions/slack-outreach.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

const findMany = mock(async () => [{ id: "u1" }, { id: "u2" }]);
const createRun = mock(async () => ({ id: "run_1" }));
const updateRun = mock(async () => ({}));
const createMany = mock(async () => ({ count: 2 }));
const auditLog = mock(async () => undefined);

mock.module("@/lib/prisma", () => ({
  prisma: {
    user: { findMany },
    slackOutreachRun: { create: createRun, update: updateRun },
    slackOutreach: { createMany },
  },
}));
mock.module("@/lib/guards", () => ({
  requireRole: async () => ({ id: "admin_1", role: "ADMIN" }),
}));
mock.module("@/lib/audit", () => ({ auditLog, auditLogSafe: auditLog }));

const { queueSlackOutreachAction } = await import("@/app/actions/slack-outreach");

describe("queueSlackOutreachAction", () => {
  beforeEach(() => {
    process.env.FEATURE_SLACK_OUTREACH = "true";
    process.env.SLACK_BOT_TOKEN = "token";
    findMany.mockClear();
    createMany.mockClear();
    createRun.mockClear();
  });

  afterEach(() => {
    delete process.env.FEATURE_SLACK_OUTREACH;
    delete process.env.SLACK_BOT_TOKEN;
  });

  it("queues only consenting, reachable, unmessaged users", async () => {
    const result = await queueSlackOutreachAction();
    expect(findMany).toHaveBeenCalledWith({
      where: {
        slackId: { notIn: [""] },
        slackDmConsent: "ALLOWED",
        slackUnreachableAt: null,
        slackOutreach: { is: null },
      },
      select: { id: true },
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [
        { userId: "u1", runId: "run_1" },
        { userId: "u2", runId: "run_1" },
      ],
      skipDuplicates: true,
    });
    expect(result).toEqual({ queued: 2, skipped: 0 });
  });

  it("does nothing when the feature is off", async () => {
    process.env.FEATURE_SLACK_OUTREACH = "false";
    const result = await queueSlackOutreachAction();
    expect(result.error).toBeDefined();
    expect(createMany).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
bun test app/actions/slack-outreach.test.ts
```

Expected: FAIL resolving `@/app/actions/slack-outreach`.

- [ ] **Step 3: Write the actions**

Create `app/actions/slack-outreach.ts`:

```ts
"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/guards";
import { auditLog } from "@/lib/audit";
import {
  isSlackOutreachEnabled,
  outreachAllowed,
  sendOutreachDm,
} from "@/lib/slack-outreach";

const batchSize = 15;
const sendSpacingMs = 1100;

export type QueueOutreachResult = {
  error?: string;
  queued?: number;
  skipped?: number;
};

export type RunOutreachBatchResult = {
  error?: string;
  sent?: number;
  failed?: number;
  unreachable?: number;
  skipped?: number;
  remaining?: number;
};

async function remainingCount(): Promise<number> {
  return prisma.slackOutreach.count({
    where: { status: { in: ["QUEUED", "FAILED"] }, attempts: { lt: 3 } },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function queueSlackOutreachAction(): Promise<QueueOutreachResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  const users = await prisma.user.findMany({
    where: {
      slackId: { notIn: [""] },
      slackDmConsent: "ALLOWED",
      slackUnreachableAt: null,
      slackOutreach: { is: null },
    },
    select: { id: true },
  });

  if (users.length === 0) return { queued: 0, skipped: 0 };

  const run = await prisma.slackOutreachRun.create({
    data: { startedByUserId: actor.id },
  });

  const created = await prisma.slackOutreach.createMany({
    data: users.map((user) => ({ userId: user.id, runId: run.id })),
    skipDuplicates: true,
  });

  if (created.count === 0) {
    await prisma.slackOutreachRun.update({
      where: { id: run.id },
      data: { status: "DONE", finishedAt: new Date() },
    });
  }

  await auditLog({
    entityType: "SlackOutreachRun",
    entityId: run.id,
    action: "SLACK_OUTREACH_QUEUED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { queued: created.count, considered: users.length },
    description: `Queued ${created.count} Slack consent DMs`,
  });

  revalidatePath("/admin/slack");
  return { queued: created.count, skipped: users.length - created.count };
}

export async function runSlackOutreachBatchAction(): Promise<RunOutreachBatchResult> {
  const actor = await requireRole("ADMIN");
  if (!isSlackOutreachEnabled()) return { error: "Slack outreach is off." };

  await prisma.$executeRaw`
    UPDATE "SlackOutreach"
    SET status = 'QUEUED'::"SlackOutreachStatus"
    WHERE status = 'SENDING'::"SlackOutreachStatus"
      AND "lastAttemptAt" < now() - interval '10 minutes'
  `;

  let run = await prisma.slackOutreachRun.findFirst({
    where: { status: "RUNNING" },
    orderBy: { createdAt: "desc" },
  });
  if (!run) {
    run = await prisma.slackOutreachRun.create({
      data: { startedByUserId: actor.id },
    });
  }
  const runId = run.id;
  if (run.cancelRequestedAt) {
    return { sent: 0, failed: 0, unreachable: 0, skipped: 0, remaining: await remainingCount() };
  }

  const claimed = await prisma.$queryRaw<
    Array<{ id: string; userId: string; clientMsgId: string }>
  >`
    UPDATE "SlackOutreach"
    SET status = 'SENDING'::"SlackOutreachStatus",
        "lastAttemptAt" = now(),
        attempts = attempts + 1
    WHERE id IN (
      SELECT id FROM "SlackOutreach"
      WHERE status IN ('QUEUED'::"SlackOutreachStatus", 'FAILED'::"SlackOutreachStatus")
        AND attempts < 3
      ORDER BY "createdAt"
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, "userId", "clientMsgId"
  `;

  let sent = 0;
  let failed = 0;
  let unreachable = 0;
  let skipped = 0;
  let configError: string | null = null;
  const handled = new Set<string>();

  for (const row of claimed) {
    const current = await prisma.slackOutreachRun.findUnique({
      where: { id: runId },
      select: { cancelRequestedAt: true },
    });
    if (current?.cancelRequestedAt) break;

    const user = await prisma.user.findUnique({
      where: { id: row.userId },
      select: {
        slackId: true,
        slackDmConsent: true,
        slackUnreachableAt: true,
      },
    });

    const skipReason = !user?.slackId
      ? "missing_slack_id"
      : user.slackDmConsent === "DENIED"
        ? "consent_withdrawn"
        : user.slackUnreachableAt
          ? "unreachable"
          : !outreachAllowed(user.slackId)
            ? "not_allowlisted"
            : null;

    if (skipReason) {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: { status: "SKIPPED", errorCode: skipReason },
      });
      handled.add(row.id);
      skipped += 1;
      continue;
    }

    const outcome = await sendOutreachDm({
      slackId: user!.slackId!,
      outreachId: row.id,
      clientMsgId: row.clientMsgId,
    });
    handled.add(row.id);

    if (outcome.ok) {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          channelId: outcome.channelId,
          messageTs: outcome.messageTs,
          sentAt: new Date(),
          errorCode: null,
        },
      });
      sent += 1;
    } else if (outcome.failureClass === "permanent") {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: { status: "UNREACHABLE", errorCode: outcome.code },
      });
      await prisma.user.update({
        where: { id: row.userId },
        data: { slackUnreachableAt: new Date(), slackUnreachableReason: outcome.code },
      });
      unreachable += 1;
    } else if (outcome.failureClass === "config") {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: { status: "QUEUED", errorCode: outcome.code },
      });
      configError = outcome.code;
      break;
    } else {
      await prisma.slackOutreach.update({
        where: { id: row.id },
        data: { status: "FAILED", errorCode: outcome.code },
      });
      failed += 1;
    }

    await sleep(sendSpacingMs);
  }

  const unhandled = claimed.filter((row) => !handled.has(row.id)).map((row) => row.id);
  if (unhandled.length > 0) {
    await prisma.slackOutreach.updateMany({
      where: { id: { in: unhandled } },
      data: { status: "QUEUED" },
    });
  }

  const remaining = await remainingCount();
  if (remaining === 0) {
    await prisma.slackOutreachRun.update({
      where: { id: runId },
      data: { status: "DONE", finishedAt: new Date() },
    });
  }

  await auditLog({
    entityType: "SlackOutreachRun",
    entityId: runId,
    action: "SLACK_OUTREACH_BATCH",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { sent, failed, unreachable, skipped, remaining, configError },
    description: `Slack outreach batch: ${sent} sent, ${failed} failed, ${unreachable} unreachable`,
  });

  revalidatePath("/admin/slack");

  if (configError) {
    return {
      error: `Slack rejected the request with "${configError}". Fix the app configuration and resume; nobody was marked unreachable.`,
      sent,
      failed,
      unreachable,
      skipped,
      remaining,
    };
  }

  return { sent, failed, unreachable, skipped, remaining };
}

export async function cancelSlackOutreachAction(): Promise<{ ok: true } | { error: string }> {
  const actor = await requireRole("ADMIN");

  const run = await prisma.slackOutreachRun.findFirst({
    where: { status: "RUNNING" },
    orderBy: { createdAt: "desc" },
  });
  if (!run) return { error: "There is no run to stop." };

  await prisma.slackOutreachRun.update({
    where: { id: run.id },
    data: { cancelRequestedAt: new Date(), status: "CANCELLED" },
  });

  await auditLog({
    entityType: "SlackOutreachRun",
    entityId: run.id,
    action: "SLACK_OUTREACH_CANCELLED",
    actor: actor.id,
    actorType: "ADMIN",
    description: "Stopped a Slack outreach run",
  });

  revalidatePath("/admin/slack");
  return { ok: true };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run:

```bash
bun test app/actions/slack-outreach.test.ts
```

Expected: PASS, 2 tests.

- [ ] **Step 5: Commit**

```bash
git add app/actions/slack-outreach.ts app/actions/slack-outreach.test.ts
git commit -m "feat(slack): queue and batch-send consent DMs"
```

---

### Task 7: Admin page and navigation

**Files:**
- Create: `app/(admin)/admin/slack/page.tsx`
- Create: `app/(admin)/admin/slack/SlackOutreachClient.tsx`
- Modify: `app/(admin)/admin-nav.tsx:5-18,44-59`

**Interfaces:**
- Consumes: the three actions from Task 6; `requireAdminPage`; `prisma`; `isSlackOutreachEnabled`, `outreachAllowlist`.
- Produces: the `/admin/slack` page.

- [ ] **Step 1: Write the server page**

Create `app/(admin)/admin/slack/page.tsx`:

```tsx
import { requireAdminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { isSlackOutreachEnabled, outreachAllowlist } from "@/lib/slack-outreach";
import SlackOutreachClient from "./SlackOutreachClient";

export const dynamic = "force-dynamic";

export default async function AdminSlackPage() {
  await requireAdminPage();

  const enabled = isSlackOutreachEnabled();
  const allowlist = outreachAllowlist();
  const allowlistCount = allowlist.length;
  const allowlistActive =
    process.env.NODE_ENV !== "production" && allowlistCount > 0;

  let eligible = 0;
  let consentGroups: Array<{
    slackDmConsent: "ALLOWED" | "DENIED";
    _count: { _all: number };
  }> = [];
  let statusGroups: Array<{ status: string; _count: { _all: number } }> = [];
  let latestRun: {
    status: string;
    createdAt: Date;
    cancelRequestedAt: Date | null;
  } | null = null;

  if (enabled) {
    [eligible, consentGroups, statusGroups, latestRun] = await Promise.all([
      prisma.user.count({
        where: {
          slackId: { notIn: [""] },
          slackDmConsent: "ALLOWED",
          slackUnreachableAt: null,
        },
      }),
      prisma.user.groupBy({
        by: ["slackDmConsent"],
        _count: { _all: true },
      }),
      prisma.slackOutreach.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      prisma.slackOutreachRun.findFirst({
        orderBy: { createdAt: "desc" },
        select: { status: true, createdAt: true, cancelRequestedAt: true },
      }),
    ]);
  }

  const consentCount = (value: "ALLOWED" | "DENIED") =>
    consentGroups.find((group) => group.slackDmConsent === value)?._count._all ?? 0;

  const statusCount = (value: string) =>
    statusGroups.find((group) => group.status === value)?._count._all ?? 0;

  return (
    <SlackOutreachClient
      enabled={enabled}
      allowlistActive={allowlistActive}
      allowlistCount={allowlistCount}
      counts={{
        eligible,
        allowed: consentCount("ALLOWED"),
        denied: consentCount("DENIED"),
        queued: statusCount("QUEUED"),
        sent: statusCount("SENT"),
        failed: statusCount("FAILED"),
        unreachable: statusCount("UNREACHABLE"),
        skipped: statusCount("SKIPPED"),
      }}
      latestRun={latestRun}
    />
  );
}
```

TypeScript narrows tuple assignments poorly, so the explicit declarations above are the version to write. The `groupBy` result only has `_count._all` because the query requests it.

- [ ] **Step 2: Write the client component**

Create `app/(admin)/admin/slack/SlackOutreachClient.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  cancelSlackOutreachAction,
  queueSlackOutreachAction,
  runSlackOutreachBatchAction,
} from "@/app/actions/slack-outreach";

type Counts = {
  eligible: number;
  allowed: number;
  denied: number;
  queued: number;
  sent: number;
  failed: number;
  unreachable: number;
  skipped: number;
};

type Props = {
  enabled: boolean;
  allowlistActive: boolean;
  allowlistCount: number;
  counts: Counts;
  latestRun: {
    status: string;
    createdAt: Date;
    cancelRequestedAt: Date | null;
  } | null;
};

export default function SlackOutreachClient({
  enabled,
  allowlistActive,
  allowlistCount,
  counts,
  latestRun,
}: Props) {
  const router = useRouter();
  const stopped = useRef(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      stopped.current = true;
    };
  }, []);

  async function queue() {
    setBusy(true);
    setStatus(null);
    const result = await queueSlackOutreachAction();
    setStatus(
      result.error ??
        `Queued ${result.queued}. ${result.skipped} were already queued or ineligible.`,
    );
    setBusy(false);
    router.refresh();
  }

  async function sendBatches() {
    if (busy) return;
    setBusy(true);
    stopped.current = false;
    try {
      for (;;) {
        if (stopped.current) break;
        const result = await runSlackOutreachBatchAction();
        if (result.error) {
          setStatus(result.error);
          break;
        }
        const sent = result.sent ?? 0;
        const remaining = result.remaining ?? 0;
        setStatus(`Sent ${sent} in this batch. ${remaining} left.`);
        router.refresh();
        if (remaining === 0) break;
      }
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    stopped.current = true;
    const result = await cancelSlackOutreachAction();
    setStatus("error" in result ? result.error : "Stopped. Resume any time.");
    router.refresh();
  }

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Slack DMs</h1>
        <p className="text-muted-foreground text-sm">
          One consent DM per person. Opting out stops every bot DM, including review
          results.
        </p>
      </div>

      {!enabled ? (
        <Card>
          <CardHeader>
            <CardTitle>Off</CardTitle>
            <CardDescription>
              Set FEATURE_SLACK_OUTREACH=true, SLACK_BOT_TOKEN,
              SLACK_SIGNING_SECRET and SLACK_UPDATES_CHANNEL_ID to enable.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          {allowlistActive && (
            <Card>
              <CardHeader>
                <CardTitle>Local allowlist active</CardTitle>
                <CardDescription>
                  Only {allowlistCount} Slack account{allowlistCount === 1 ? "" : "s"} can
                  receive a DM. Everyone else is skipped without a Slack call.
                </CardDescription>
              </CardHeader>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Audience</CardTitle>
                <CardDescription>{counts.eligible} people can be queued.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row label="Updates allowed" value={counts.allowed} />
                <Row label="Opted out" value={counts.denied} />
                <Separator />
                <Row label="Queued" value={counts.queued} />
                <Row label="Sent" value={counts.sent} />
                <Row label="Failed" value={counts.failed} />
                <Row label="Unreachable" value={counts.unreachable} />
                <Row label="Skipped" value={counts.skipped} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Send</CardTitle>
                <CardDescription>
                  Batches of 15, about one per second. Closing this tab pauses the run.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm">
                  {counts.sent} sent, {counts.queued} waiting.
                </p>
                {latestRun && (
                  <p className="text-muted-foreground text-xs">
                    Last run: {latestRun.status.toLowerCase()} ·{" "}
                    {latestRun.createdAt.toLocaleString()}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button onClick={queue} disabled={busy}>
                    Queue DMs
                  </Button>
                  <Button onClick={sendBatches} disabled={busy} variant="secondary">
                    {busy ? "Sending…" : "Send next batch"}
                  </Button>
                  <Button onClick={stop} disabled={!busy} variant="outline">
                    Stop
                  </Button>
                </div>
                {status && <p className="text-sm">{status}</p>}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Preview</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>
                Hey — it&apos;s the Embassy team. We&apos;ve started a channel for
                updates, and we&apos;ll sometimes DM you things worth a look: deadlines,
                new features, that kind of thing. You can stop DMs any time.
              </p>
              <div className="flex gap-2">
                <Button disabled>Join the channel</Button>
                <Button disabled variant="destructive">
                  Stop DMs from Embassy
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between">
      <span>{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}
```

- [ ] **Step 3: Add the nav entry**

In `app/(admin)/admin-nav.tsx`, add `MessageCircleIcon` to the lucide import and add to `NAV_ITEMS` after the raffle entry:

```tsx
  { href: "/admin/slack", label: "Slack DMs", icon: MessageCircleIcon },
```

- [ ] **Step 4: Verify page guards and types**

Run:

```bash
bun test tests/admin-page-guards.test.ts
bunx tsc --noEmit
```

Expected: PASS, and the page appears in the guard walk. `/admin/slack` uses `requireAdminPage`, so the SUPERADMIN list stays unchanged.

- [ ] **Step 5: Commit**

```bash
git add "app/(admin)/admin/slack" "app/(admin)/admin-nav.tsx"
git commit -m "feat(admin): add Slack outreach page"
```

---

### Task 8: Consent guard on review DMs

**Files:**
- Modify: `lib/services/review-notify.service.ts:13-34`
- Test: `lib/services/review-notify.service.test.ts`

**Interfaces:**
- Consumes: `submission.user.slackDmConsent`, `submission.user.slackUnreachableAt`.
- Produces: review DMs skipped for `DENIED` and unreachable users.

- [ ] **Step 1: Write the failing test**

Create `lib/services/review-notify.service.test.ts`:

```ts
import { beforeEach, describe, expect, it, mock } from "bun:test";

const findUnique = mock(async () => null);
const sendReviewDm = mock(async () => ({ ok: true as const }));
const auditLogSafe = mock(async () => undefined);

mock.module("@/lib/prisma", () => ({
  prisma: { submission: { findUnique } },
}));
mock.module("@/lib/slack", () => ({
  isSlackEnabled: () => true,
  sendReviewDm,
}));
mock.module("@/lib/audit", () => ({ auditLogSafe }));

const { notifyMakerOfReview } = await import("@/lib/services/review-notify.service");

function submission(user: Record<string, unknown>) {
  return {
    id: "sub_1",
    title: "Project",
    status: "ACCEPTED",
    ariDecision: null,
    reviewReason: null,
    user: { slackId: "U1", ...user },
  };
}

describe("notifyMakerOfReview consent", () => {
  beforeEach(() => {
    findUnique.mockClear();
    sendReviewDm.mockClear();
  });

  it("sends when consent is allowed", async () => {
    findUnique.mockImplementation(async () => submission({ slackDmConsent: "ALLOWED" }));
    await notifyMakerOfReview("sub_1");
    expect(sendReviewDm).toHaveBeenCalled();
  });

  it("skips when consent is denied", async () => {
    findUnique.mockImplementation(async () => submission({ slackDmConsent: "DENIED" }));
    await notifyMakerOfReview("sub_1");
    expect(sendReviewDm).not.toHaveBeenCalled();
  });

  it("skips when the person is unreachable", async () => {
    findUnique.mockImplementation(async () =>
      submission({ slackDmConsent: "ALLOWED", slackUnreachableAt: new Date() }),
    );
    await notifyMakerOfReview("sub_1");
    expect(sendReviewDm).not.toHaveBeenCalled();
  });
});
```

TypeScript may complain that the mock return type does not match `Prisma`'s payload. If so, cast the mock result with `as unknown as never`.

- [ ] **Step 2: Run the test to verify it fails**

Run:

```bash
bun test lib/services/review-notify.service.test.ts
```

Expected: FAIL on the denied and unreachable cases.

- [ ] **Step 3: Add the guard**

In `lib/services/review-notify.service.ts`, extend the user select:

```ts
        user: {
          select: {
            slackId: true,
            slackDmConsent: true,
            slackUnreachableAt: true,
            slackUnreachableReason: true,
          },
        },
```

After the `slackId` check:

```ts
    if (submission.user?.slackDmConsent === "DENIED") {
      notifyLog.info(
        { submissionId },
        "maker opted out of Slack DMs; review DM not sent",
      );
      return;
    }
    if (submission.user?.slackUnreachableAt) {
      notifyLog.info(
        { submissionId, reason: submission.user.slackUnreachableReason ?? "unknown" },
        "maker is unreachable on Slack; review DM not sent",
      );
      return;
    }
```

Add `slackUnreachableReason: true` to the select and use it in the log.

- [ ] **Step 4: Run the test to verify it passes**

Run:

```bash
bun test lib/services/review-notify.service.test.ts
```

Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/services/review-notify.service.ts lib/services/review-notify.service.test.ts
git commit -m "feat(slack): honour opt-outs for review DMs"
```

---

### Task 9: Full validation

**Files:** none.

- [ ] **Step 1: Type-check**

```bash
bunx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 2: Lint**

```bash
bun run lint
```

Expected: no errors. Fix only issues in files this plan touched; do not reformat unrelated files.

- [ ] **Step 3: Tests**

```bash
bun test
```

Expected: PASS, including the existing admin guard, API auth coverage, and Ari hygiene suites.

- [ ] **Step 4: Build**

```bash
bun run build
```

Expected: success. `FEATURE_SLACK_OUTREACH` stays off in the build environment, so no Slack configuration is required.

- [ ] **Step 5: Manual local check, without sending to anyone**

1. In the untracked `.env`, set:

   ```bash
   FEATURE_SLACK_OUTREACH="true"
   SLACK_SIGNING_SECRET="<from the Slack app>"
   SLACK_UPDATES_CHANNEL_ID="<channel id>"
   SLACK_OUTREACH_ALLOWED_SLACK_IDS="<your own Slack id>"
   ```

2. Start `bun run dev` and open `/admin/slack` as an admin.
3. Queue DMs. Confirm the queued count equals the allowlisted reachable users, not the whole table.
4. Send one batch. Only your DM arrives.
5. Click `Stop DMs from Embassy`, confirm the database shows `DENIED` and the message is replaced with `Turn DMs back on`.
6. Click `Turn DMs back on`, confirm `ALLOWED`.
7. For the join button, confirm either the invite or the fallback link appears.
8. Set `SLACK_OUTREACH_ALLOWED_SLACK_IDS=""`, queue remains, send: every row becomes `SKIPPED` with `not_allowlisted`, and no Slack call is made.

- [ ] **Step 6: Handoff summary**

Report what changed, the migration name, the four new env variables, the Slack app changes (scopes plus the interactivity URL), and every command run with its result. Call out that `bun run check` does not exist and `bunx tsc --noEmit` was used instead.

---

## Self-Review

**Spec coverage**

- Schema, consent, unreachable fields, outbox, run: Task 1.
- Queue idempotency and the filter: Task 6.
- Batched claim, recovery, spacing, cancel, client_msg_id: Tasks 2 and 6.
- Two-button copy, joined/denied/allowed states: Task 3.
- Signature, timestamp, immediate ack, `after()`: Tasks 4 and 5.
- Invite, `already_in_channel`, fallback link: Tasks 3 and 4.
- Permanent, transient, config classification: Task 2, applied in Task 6.
- Allowlist dev guard: Task 3, enforced in Task 6, surfaced in Task 7.
- Review DM opt-out: Task 8.
- Env variables and `.env.example`: Task 1.
- Audit entries: Tasks 4 and 6.
- Local-only rollout: Task 9.

**Placeholders:** none. Every code step carries the code.

**Type consistency:** `SlackSendOutcome`, `SlackFailureClass`, `SlackBlockAction`, and the action names are declared once in Tasks 2–4 and used unchanged afterwards. `outreachAllowed` takes `(slackId, nodeEnv?, allowlist?)` everywhere.
