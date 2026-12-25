import { describe, expect, it } from "bun:test";
import { fitColumns, inked, layOutSkyline, type Maker } from "./skylineLayout";

const makers = (count: number, youAt = -1): Maker[] =>
  Array.from({ length: count }, (_, i) => ({
    name: `maker ${i}`,
    face: false,
    src: null,
    place: i + 1,
    current: count - i,
    you: i === youAt,
  }));

const noCorner = { width: 0, height: 0 };

describe("skyline", () => {
  it("shows everyone while there is room", () => {
    expect(fitColumns(makers(5), 358)).toHaveLength(5);
  });

  it("keeps the top ones and you when there is not", () => {
    const shown = fitColumns(makers(100, 90), 40);
    expect(shown).toHaveLength(10);
    expect(shown[0]!.name).toBe("maker 0");
    expect(shown[9]!.name).toBe("maker 90");
  });

  it("shares the width, never under a pixel and a gap", () => {
    expect(layOutSkyline(makers(38), 836, noCorner).step).toBe(22);
    expect(layOutSkyline(makers(38), 836, noCorner).column).toBe(16);
    const narrow = layOutSkyline(makers(300), 358, noCorner);
    expect([narrow.step, narrow.column]).toEqual([4, 2]);
  });

  it("grows taller before a column reaches the top three", () => {
    const tied = makers(38).map((maker) => ({ ...maker, current: 60 }));
    const corner = { width: 280, height: 110 };
    expect(layOutSkyline(tied, 836, noCorner).height).toBe(236);
    expect(layOutSkyline(tied, 836, corner).height).toBe(272);
  });

  it("copes with nobody", () => {
    expect(layOutSkyline([], 358, noCorner).shown).toEqual([]);
  });

  it("is denser at the top of a column than at its foot", () => {
    const row = (up: number) =>
      [0, 1, 2, 3].filter((across) => inked(across, up, 40, false)).length;
    expect(row(39)).toBeGreaterThan(row(0));
  });
});
