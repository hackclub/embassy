import Link from "next/link";
import { ArrowUpRightIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export type OverviewTile = {
  label: string;
  value: number;
  hint: string;
  href: string;
  warn?: boolean;
};

export default function OverviewTiles({ tiles }: { tiles: OverviewTile[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((tile) => (
        <Card key={tile.label} className="relative">
          <CardContent className="flex flex-col gap-1">
            <Link
              href={tile.href}
              className="flex items-center justify-between gap-2 text-sm text-muted-foreground after:absolute after:inset-0 hover:text-foreground"
            >
              {tile.label}
              <ArrowUpRightIcon aria-hidden="true" className="size-4 shrink-0" />
            </Link>
            <p
              className={`text-3xl font-semibold tabular-nums ${tile.warn ? "text-status-warning-fg" : ""}`}
            >
              {tile.value.toLocaleString("en-GB")}
            </p>
            <p className="text-xs text-muted-foreground">{tile.hint}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
