import { describe, expect, it } from "bun:test";
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { actionErrorMessage, outdatedPageMessage } from "./actionError";

describe("actionErrorMessage", () => {
  it("asks for a refresh only when the page is older than the server", () => {
    expect(actionErrorMessage(new UnrecognizedActionError("gone"))).toBe(outdatedPageMessage);
    expect(actionErrorMessage(new Error("Failed to fetch"))).not.toBe(outdatedPageMessage);
    expect(actionErrorMessage(null)).not.toBe(outdatedPageMessage);
  });
});
