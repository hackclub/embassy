"use client";

import Image from "next/image";
import { useState } from "react";
import { SHOP_CATEGORIES, SHOP_ITEMS, initials } from "./shop";

/**
 * The shop grid: category chips filter client-side and instantly. The grid
 * keeps a min-height so filtering never jumps the page. Every card is one
 * anchor to the sign-in route, and its name/image/price all come from the
 * same SHOP_ITEMS record (see data-* attributes, asserted by check-layout).
 */
const SIGNIN_SHOP = "/api/auth/signin?callbackUrl=/me/shop";

export default function ShopGrid() {
  const [active, setActive] = useState("All");

  const visible =
    active === "All"
      ? SHOP_ITEMS
      : SHOP_ITEMS.filter((i) => i.category === active);

  return (
    <>
      <ul className="rw-shop__chips" aria-label="Filter items by category">
        {["All", ...SHOP_CATEGORIES].map((cat) => (
          <li key={cat}>
            <button
              type="button"
              className="rw-chip"
              aria-pressed={active === cat}
              onClick={() => setActive(cat)}
            >
              {cat}
            </button>
          </li>
        ))}
      </ul>
      <ul className="rw-shop__grid" data-check-group aria-live="polite">
        {visible.map((item) => {
          const soldOut = item.stock !== null && item.stock <= 0;
          return (
            <li key={item.name} style={{ display: "contents" }}>
              <a
                className={`rw-card${soldOut ? " rw-card--soldout" : ""}`}
                data-check
                data-name={item.name}
                data-img={item.image ?? "initials"}
                data-credits={String(item.credits)}
                href={SIGNIN_SHOP}
              >
                <span className="rw-card__media">
                  <span className="rw-card__tag rw-tag">{item.category}</span>
                  {soldOut && (
                    <span className="rw-card__tag rw-tag rw-tag--red" style={{ top: 48 }}>
                      Sold out
                    </span>
                  )}
                  {item.image ? (
                    <Image
                      src={item.image}
                      alt={item.imageAlt}
                      width={item.imageWidth}
                      height={item.imageHeight}
                      loading="lazy"
                      decoding="async"
                      sizes="(max-width: 768px) 50vw, 300px"
                    />
                  ) : (
                    <span className="rw-card__initials" aria-hidden="true">
                      {initials(item.name)}
                    </span>
                  )}
                </span>
                <span className="rw-card__body">
                  <span className="rw-card__name">{item.name}</span>
                  <span className="rw-card__bottom">
                    <span className="rw-card__price">
                      <b>{item.credits}</b>
                      <span>CR</span>
                    </span>
                    <span className="rw-card__cta">Get it →</span>
                  </span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}
