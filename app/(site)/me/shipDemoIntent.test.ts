import { describe, expect, test } from "bun:test";
import { notifyShipDemoTorn, onShipDemoTorn } from "./shipDemoIntent";

describe("ship demo bus", () => {
  test("a torn notice reaches its listener and stops after unsubscribe", () => {
    let calls = 0;
    const stop = onShipDemoTorn(() => {
      calls += 1;
    });
    notifyShipDemoTorn();
    stop();
    notifyShipDemoTorn();
    expect(calls).toBe(1);
  });
});
