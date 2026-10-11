import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ShopItemCard, { buyBlocker, type ShopItem } from "./ShopItemCard";
import { stamps } from "./stamps";

function item(over: Partial<ShopItem> = {}): ShopItem {
  return {
    id: "si_1",
    name: "Hacker Sticker Pack",
    description: "Freshly baked stickers",
    imageUrl: "/stuff/casio.png",
    price: 10,
    stock: -1,
    maxPerUser: -1,
    owned: 0,
    inStock: true,
    requiresPassport: false,
    hasActiveOrder: false,
    ...over,
  };
}

const card = (i: ShopItem, balance = 100, selfHosted = false) =>
  renderToStaticMarkup(
    <ShopItemCard item={i} balance={balance} address={null} selfHosted={selfHosted} />,
  );

describe("the currency is called stamps", () => {
  it("uses the singular for one and the plural for anything else", () => {
    expect(stamps(1)).toBe("stamp");
    expect(stamps(0)).toBe("stamps");
    expect(stamps(2)).toBe("stamps");
  });

  it("names the price in stamps on the card and in its accessible name", () => {
    const one = card(item({ price: 1 }));
    expect(one).toContain(">1 stamp</span>");
    expect(one).not.toContain("1 stamps");
    const many = card(item({ price: 10 }));
    expect(many).toContain(">10 stamps</span>");
    expect(many).not.toContain("10 credit");
  });

  it("still calls it credits nowhere in the maker-facing shop", () => {
    const html = card(item({ price: 10 }), 2);
    expect(html).not.toContain("credit");
  });
});

describe("the item is image, then name, then price", () => {
  const html = card(item());

  it("puts the image first, the name second and the badge third", () => {
    const img = html.indexOf("<img");
    const name = html.indexOf("Hacker Sticker Pack</span>");
    const badge = html.indexOf(">10 stamps</span>");
    expect(img).toBeGreaterThan(-1);
    expect(name).toBeGreaterThan(img);
    expect(badge).toBeGreaterThan(name);
  });

  it("has no card, no border and no box around the item", () => {
    expect(html).not.toContain("data-slot=\"card\"");
    expect(html).not.toContain("data-variant=\"square\"");
  });

  it("gives the image a white halo that follows the cutout", () => {
    expect(html).toContain("drop-shadow(0_0_2px_rgb(255_255_255))");
    expect(html).toContain("object-contain");
    expect(html).toContain("grayscale(1)");
  });

  it("puts the price in a black rectangular badge with white uppercase text", () => {
    const badge = html.match(/<span[^>]*data-slot="badge"[\s\S]*?<\/span>/)?.[0] ?? "";
    expect(badge).toContain("rounded-none");
    expect(badge).toContain("bg-govuk-black");
    expect(badge).toContain(">10 stamps</span>");
    expect(badge).toContain("uppercase");
    expect(badge).toContain("text-govuk-white");
  });

  it("keeps the whole item one keyboard reachable click target", () => {
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toMatch(/<button[^>]*>/);
    expect(html).toContain("Hacker Sticker Pack, 10 stamps.");
  });

  it("reads the same way for every item, whatever the price", () => {
    for (const price of [1, 10, 50]) {
      const rendered = card(item({ price }));
      const img = rendered.indexOf("<img");
      const name = rendered.indexOf("Hacker Sticker Pack</span>");
      const badge = rendered.indexOf(`>${price} stamp${price === 1 ? "" : "s"}</span>`);
      expect(img).toBeGreaterThan(-1);
      expect(name).toBeGreaterThan(img);
      expect(badge).toBeGreaterThan(name);
    }
  });
});

describe("the unaffordable state is announced and visible", () => {
  it("names the shortfall in words and in the accessible name", () => {
    const html = card(item({ price: 50 }), 30);
    expect(html).toContain("You need 20 more stamps to afford this.");
    expect(html).toContain(
      'aria-label="Hacker Sticker Pack, 50 stamps. You need 20 more stamps to afford this."',
    );
  });

  it("dims the image without hiding the price", () => {
    const html = card(item({ price: 50 }), 30);
    expect(html).toContain("opacity-55");
    expect(html).toContain("50 stamps");
  });

  it("still opens the dialog, because greying is not removing", () => {
    const html = card(item({ price: 50 }), 30);
    expect(html).toContain('aria-haspopup="dialog"');
  });
});

describe("buyBlocker", () => {
  it("says what is wrong in stamps, in the spoken channel only", () => {
    expect(buyBlocker({ item: item({ price: 50 }), balance: 49 })).toEqual({
      visible: null,
      spoken: "You need 1 more stamp to afford this.",
    });
  });

  it("announces the shortfall without printing it on the card", () => {
    const i = item({ price: 50 });
    const blocker = buyBlocker({ item: i, balance: 30 });
    const html = card(i, 30);
    expect(html).toContain(
      `aria-label="Hacker Sticker Pack, 50 stamps. ${blocker.spoken}"`,
    );
    const visible = html.match(/<span class="flex min-h-9[^"]*">([^<]*)</);
    expect(visible?.[1]).toBe("");
  });

  it("still prints the states a maker has to act on", () => {
    const sold = buyBlocker({ item: item({ inStock: false }), balance: 500 });
    expect(sold.visible).toBe("Hacker Sticker Pack is sold out right now.");
    expect(card(item({ inStock: false }), 500)).toContain(sold.visible!);

    const capped = buyBlocker({ item: item({ maxPerUser: 2, owned: 2 }), balance: 500 });
    expect(capped.visible).toBe("You have bought every Hacker Sticker Pack you can.");

    const passport = buyBlocker({
      item: item({ requiresPassport: true, hasActiveOrder: true }),
      balance: 500,
    });
    expect(passport.visible).toBe("You already have a passport on the way.");
  });

  it("lets an affordable in stock item through", () => {
    expect(buyBlocker({ item: item({ price: 10 }), balance: 10 })).toEqual({
      visible: null,
      spoken: null,
    });
  });
});
describe("a self-hosted sticker image", () => {
  const url =
    "https://embassy.hackclub.com/api/images/shop/cmuvzy24g0003019e9g30g8r0/b666fcabf5dc4121972c7b006cc05e65.webp";

  it("bypasses the image optimizer, which would fetch our own hostname back", () => {
    const html = card(item({ imageUrl: url }), 100, true);
    expect(html).toContain(`src="${url}"`);
    expect(html).not.toContain("/_next/image");
    expect(html).not.toContain("url=https");
  });

  it("leaves the optimizer in place for an image on another host", () => {
    const html = card(item({ imageUrl: "https://img.example.com/shop/u1/a.webp" }), 100, false);
    expect(html).toContain("/_next/image");
    expect(html).not.toContain(`src="https://img.example.com/shop/u1/a.webp"`);
  });

  it("keeps the dimensions next/image needs for the layout box", () => {
    const html = card(item({ imageUrl: url }), 100, true);
    expect(html).toContain('width="600"');
    expect(html).toContain('height="600"');
  });
});
