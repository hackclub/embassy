import { describe, expect, test } from "bun:test";
import { onProjectJournalRequest, requestProjectJournal } from "./journalIntent";

describe("journal intent bus", () => {
  test("a request reaches its listener and stops after unsubscribe", () => {
    const seen: string[] = [];
    const stop = onProjectJournalRequest((intent) => {
      seen.push(intent.projectId);
    });
    requestProjectJournal("p1");
    stop();
    requestProjectJournal("p2");
    expect(seen).toEqual(["p1"]);
  });
});
