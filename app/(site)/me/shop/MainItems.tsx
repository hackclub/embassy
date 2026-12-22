import type { ReactNode } from "react";
import MainItemCard from "./MainItemCard";
import { pickMainItems } from "./mainItems";
import type { ShopEntry } from "./ShopBrowser";

const columns = [
  "max-w-md",
  "md:grid-cols-[2fr_1.3fr]",
  "md:grid-cols-2 lg:grid-cols-[2fr_2fr_1.3fr]",
];

export default function MainItems({
  entries,
  balance,
  children,
}: {
  entries: ShopEntry[];
  balance: number;
  children: ReactNode;
}) {
  const items = pickMainItems(entries);
  return (
    <div className={`mb-8 grid grid-cols-1 gap-4 ${columns[items.length]}`}>
      {items.map((item) => (
        <MainItemCard key={item.id} item={item} balance={balance} />
      ))}
      <div
        className={`flex min-w-0 flex-col ${items.length === 2 ? "md:col-span-2 lg:col-span-1" : ""}`}
      >
        {children}
      </div>
    </div>
  );
}
