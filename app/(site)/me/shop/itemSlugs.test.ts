import { describe, expect, test } from "bun:test";
import { itemSlugs, slugify } from "./itemSlugs";

describe("item slugs", () => {
  test("turns names into readable links", () => {
    expect(slugify("SNACKS! 5$ grant")).toBe("snacks-5-grant");
    expect(slugify("Rubik's Cube 3x3")).toBe("rubiks-cube-3x3");
    expect(slugify("Pokémon (2nd gen)")).toBe("pokemon-2nd-gen");
  });

  test("keeps items with the same name apart", () => {
    const slugs = itemSlugs([
      { id: "item-aaaaaa", name: "Stickers" },
      { id: "item-bbbbbb", name: "STICKERS!" },
      { id: "item-cccccc", name: "Watch" },
    ]);
    expect([...slugs.values()]).toEqual(["stickers-aaaaaa", "stickers-bbbbbb", "watch"]);
  });

  test("falls back to the id when a name has no latin letters", () => {
    expect(itemSlugs([{ id: "item-dddddd", name: "🎁" }]).get("item-dddddd")).toBe("item-dddddd");
  });
});
