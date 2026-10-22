import { describe, expect, it, mock } from "bun:test";
import { YSWS_START_DATE } from "@/lib/constants";
import type { ProjectCardData } from "./ProjectCard";

type Read =
  | { kind: "ok"; seconds: Map<string, number>; missing: string[]; archived: string[] }
  | { kind: "expired" }
  | { kind: "unavailable" };

let read: Read = { kind: "ok", seconds: new Map(), missing: [], archived: [] };
let startDates: string[] = [];

mock.module("@/lib/hackatime", () => ({
  getLinkedAccount: async () => ({ hackatimeUid: "ht_1", accessToken: "token" }),
  readTrackedTime: async (_token: string, _names: string[], startDate: string) => {
    startDates.push(startDate);
    return read;
  },
}));

const { attachHackatimeHours } = await import("./projectData");

function card(over: Partial<ProjectCardData> = {}): ProjectCardData {
  return {
    id: "p1",
    title: "Kyoumi",
    description: null,
    githubUrl: null,
    demoUrl: null,
    hackatimeProjects: ["kyoumi"],
    aiDeclaration: null,
    thumbnailUrl: null,
    track: "software",
    submissionStatus: "DRAFT",
    reviewReason: null,
    hackatimeHours: null,
    ariSendError: null,
    creditsAwarded: null,
    ariDecision: null,
    unifiedError: null,
    journalClosed: false,
    journalEntries: [],
    ...over,
  };
}

describe("syncing the card with Hackatime", () => {
  it("reads the same window the submit path reads", async () => {
    read = { kind: "ok", seconds: new Map([["kyoumi", 3600]]), missing: [], archived: [] };
    startDates = [];
    await attachHackatimeHours([card()], "u1");
    expect(startDates).toEqual([YSWS_START_DATE]);
  });

  it("sums every linked project into the shippable figure", async () => {
    read = {
      kind: "ok",
      seconds: new Map([
        ["kyoumi", 3600],
        ["setsuna", 1800],
      ]),
      missing: [],
      archived: [],
    };
    const [synced] = await attachHackatimeHours(
      [card({ hackatimeProjects: ["kyoumi", "setsuna"] })],
      "u1",
    );
    expect(synced?.hackatimeHours).toBe(1.5);
  });

  it("does not overwrite a settled submission's recorded hours", async () => {
    for (const status of ["SUBMITTED", "ACCEPTED"] as const) {
      read = { kind: "ok", seconds: new Map([["kyoumi", 3600]]), missing: [], archived: [] };
      const [synced] = await attachHackatimeHours(
        [card({ submissionStatus: status, hackatimeHours: 3 })],
        "u1",
      );
      expect(synced?.hackatimeHours).toBe(3);
    }
  });

  it("leaves cards alone when Hackatime cannot be read", async () => {
    for (const unavailable of [
      { kind: "unavailable" as const },
      { kind: "expired" as const },
    ]) {
      read = unavailable;
      const [same] = await attachHackatimeHours(
        [card({ hackatimeHours: 3 })],
        "u1",
      );
      expect(same?.hackatimeHours).toBe(3);
    }
  });

  it("does not report a partial figure when a linked project is missing", async () => {
    read = {
      kind: "ok",
      seconds: new Map([["kyoumi", 3600]]),
      missing: ["setsuna"],
      archived: [],
    };
    const [same] = await attachHackatimeHours(
      [card({ hackatimeProjects: ["kyoumi", "setsuna"] })],
      "u1",
    );
    expect(same?.hackatimeHours).toBeNull();
  });

  it("never touches a card with no Hackatime link", async () => {
    read = { kind: "ok", seconds: new Map(), missing: [], archived: [] };
    const [same] = await attachHackatimeHours(
      [card({ hackatimeProjects: [] })],
      "u1",
    );
    expect(same?.hackatimeHours).toBeNull();
  });
});
