import { StatusPill } from "@/components/console/status-pill";
import { stampCostLabel, worstStampCheck } from "@/lib/shop-cost";
import type { ItemRow } from "./ShopAdminClient";

export default function ItemBadges({ item }: { item: ItemRow }) {
  const label = stampCostLabel(worstStampCheck(item, item.regionalPrices));
  return (
    <>
      {item.separateQueue && <StatusPill tone="info">Slow queue</StatusPill>}
      {item.costCents === null && <StatusPill tone="neutral">No cost set</StatusPill>}
      {label && <StatusPill tone="warning">{label}</StatusPill>}
    </>
  );
}
