import { describe, expect, test } from "bun:test";
import { summariseOrderPipeline } from "./orderPipeline";

describe("summariseOrderPipeline", () => {
  test("counts delivered and cancelled orders as closed, errors as open", () => {
    const pipeline = summariseOrderPipeline([
      { state: "DELIVERED", count: 7 },
      { state: "AWAITING_RECIPIENT_DETAILS", count: 3 },
      { state: "CANCELLED", count: 2 },
      { state: "ERROR", count: 1 },
      { state: "SHIPPING", count: 4 },
    ]);

    expect(pipeline).toMatchObject({
      total: 17,
      open: 8,
      awaitingRecipient: 3,
      errored: 1,
      delivered: 7,
    });
  });

  test("lists stages in workflow order and drops empty ones", () => {
    const pipeline = summariseOrderPipeline([
      { state: "ERROR", count: 1 },
      { state: "SHIPPING", count: 0 },
      { state: "DRAFT_READY", count: 2 },
      { state: "AWAITING_RECIPIENT_DETAILS", count: 5 },
    ]);

    expect(pipeline.stages).toEqual([
      { state: "AWAITING_RECIPIENT_DETAILS", label: "Awaiting details", count: 5 },
      { state: "DRAFT_READY", label: "Draft ready", count: 2 },
      { state: "ERROR", label: "Error", count: 1 },
    ]);
  });

  test("reports zeros when there are no orders", () => {
    expect(summariseOrderPipeline([])).toEqual({
      total: 0,
      open: 0,
      awaitingRecipient: 0,
      errored: 0,
      delivered: 0,
      stages: [],
    });
  });
});
