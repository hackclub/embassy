import { describe, expect, it, mock } from "bun:test";

mock.module("@/lib/prisma", () => ({ prisma: {} }));

const { parseMemberLeftEvent } = await import(
  "@/lib/services/slackChannelLeave.service"
);

describe("parseMemberLeftEvent", () => {
  it("reads the user and channel from a member_left_channel callback", () => {
    expect(
      parseMemberLeftEvent({
        type: "event_callback",
        event_id: "Ev1",
        event: {
          type: "member_left_channel",
          user: "U0123ABCD",
          channel: "C0C0XNCCM8F",
          channel_type: "C",
          team: "T1",
        },
      }),
    ).toEqual({ slackId: "U0123ABCD", channelId: "C0C0XNCCM8F" });
  });

  it("ignores joins, messages and malformed payloads", () => {
    const joined = {
      type: "event_callback",
      event: { type: "member_joined_channel", user: "U1", channel: "C1" },
    };
    expect(parseMemberLeftEvent(joined)).toBeNull();
    expect(
      parseMemberLeftEvent({
        type: "event_callback",
        event: { type: "message", user: "U1", channel: "C1", text: "hi" },
      }),
    ).toBeNull();
    expect(
      parseMemberLeftEvent({
        type: "event_callback",
        event: { type: "member_left_channel", user: "", channel: "C1" },
      }),
    ).toBeNull();
    expect(parseMemberLeftEvent({ type: "url_verification" })).toBeNull();
    expect(parseMemberLeftEvent(null)).toBeNull();
  });
});
