import { describe, expect, it } from "bun:test";
import type { AriReview } from "@hackclub/ari";
import { approvedHoursFrom } from "@/lib/ari-review-fields";
import {
  findCollaborator,
  teammateReview,
  type AriCollaborator,
} from "@/lib/ari-team";

function collaborator(
  overrides: Partial<AriCollaborator> = {},
): AriCollaborator {
  return {
    email: "mate@example.test",
    name: "Mate",
    slack_id: "U2",
    hackatime_id: "ht-mate",
    ...overrides,
  };
}

const makerReview: AriReview = {
  note_to_maker: "Great ship",
  reviewer: null,
  approved_hours: 9,
  minutes_breakdown: { hackatime: 540, journals: 0, lapse: 0, program: 0 },
  justification: { technical_features: "A rover" },
};

describe("findCollaborator", () => {
  it("matches a teammate by email, ignoring case and padding", () => {
    const found = findCollaborator(
      [collaborator({ email: " Mate@Example.test " })],
      {
        email: "mate@example.test",
        slackId: null,
      },
    );
    expect(found?.slack_id).toBe("U2");
  });

  it("falls back to the slack id when the email differs", () => {
    const found = findCollaborator(
      [collaborator({ email: "other@example.test" })],
      {
        email: "mate@example.test",
        slackId: "U2",
      },
    );
    expect(found?.email).toBe("other@example.test");
  });

  it("finds nobody when neither identity matches", () => {
    expect(
      findCollaborator([collaborator()], {
        email: "stranger@example.test",
        slackId: "U9",
      }),
    ).toBeNull();
    expect(
      findCollaborator(undefined, {
        email: "mate@example.test",
        slackId: "U2",
      }),
    ).toBeNull();
  });
});

describe("teammateReview", () => {
  it("pays a teammate their own approved hours, never the maker's", () => {
    const review = teammateReview(
      makerReview,
      collaborator({ approved_hours: 4 }),
    );
    expect(approvedHoursFrom(review)).toBe(4);
    expect(review.justification?.technical_features).toBe("A rover");
  });

  it("pays a teammate from approved_seconds and prefers it over minutes", () => {
    const review = teammateReview(
      makerReview,
      collaborator({ approved_seconds: 5400, approved_minutes: 600 }),
    );
    expect(approvedHoursFrom(review)).toBe(1.5);
  });

  it("ignores a nonsense seconds figure and carries no hours", () => {
    const review = teammateReview(
      { ...makerReview, approved_seconds: 32400 } as AriReview,
      collaborator({ approved_seconds: -5 }),
    );
    expect(approvedHoursFrom(review)).toBeUndefined();
  });

  it("treats a null or absent seconds figure as no hours", () => {
    const leadHours = { ...makerReview, approved_seconds: 32400 } as AriReview;
    expect(
      approvedHoursFrom(
        teammateReview(leadHours, collaborator({ approved_seconds: null as never })),
      ),
    ).toBeUndefined();
    expect(approvedHoursFrom(teammateReview(leadHours, collaborator()))).toBeUndefined();
  });

  it("keeps an explicit zero seconds figure as a decision, distinct from none", () => {
    const review = teammateReview(
      { ...makerReview, approved_seconds: 32400 } as AriReview,
      collaborator({ approved_seconds: 0 }),
    );
    expect(approvedHoursFrom(review)).toBe(0);
  });

  it("carries no hours when ari sent no entry for the teammate", () => {
    const review = teammateReview(
      { ...makerReview, approved_seconds: 32400 } as AriReview,
      null,
    );
    expect(approvedHoursFrom(review)).toBeUndefined();
    expect(review.note_to_maker).toBe("Great ship");
  });

  it("drops the maker's program minutes along with the maker's hours", () => {
    const review = teammateReview(
      makerReview,
      collaborator({ approved_minutes: 120 }),
    );
    expect(review.minutes_breakdown).toBeUndefined();
    expect(approvedHoursFrom(review)).toBe(2);
  });

  it("prefers the teammate's own note and keeps the shared one otherwise", () => {
    expect(
      teammateReview(
        makerReview,
        collaborator({ note_to_maker: "Nice wiring" }),
      ).note_to_maker,
    ).toBe("Nice wiring");
    expect(teammateReview(makerReview, collaborator()).note_to_maker).toBe(
      "Great ship",
    );
  });
});
