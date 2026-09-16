import Link from "next/link";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export type ListRow = {
  id: string;
  title: string;
  subtitle?: string;
  meta?: string;
  href?: string;
};

export default function ListCard({
  title,
  description,
  rows,
  viewAllHref,
  viewAllLabel = "View all",
  emptyText = "Nothing here yet.",
}: {
  title: string;
  description?: string;
  rows: ListRow[];
  viewAllHref?: string;
  viewAllLabel?: string;
  emptyText?: string;
}) {
  return (
    <Card className="h-full">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {viewAllHref && (
          <CardAction>
            <Link
              href={viewAllHref}
              className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {viewAllLabel}
            </Link>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {emptyText}
          </p>
        ) : (
          <ul className="space-y-4">
            {rows.map((row) => (
              <li key={row.id} className="flex items-center gap-3 text-sm">
                <div className="min-w-0 flex-1">
                  {row.href ? (
                    <Link
                      href={row.href}
                      className="block truncate font-medium underline-offset-4 hover:underline"
                    >
                      {row.title}
                    </Link>
                  ) : (
                    <p className="truncate font-medium">{row.title}</p>
                  )}
                  {row.subtitle && (
                    <p className="truncate text-xs text-muted-foreground">
                      {row.subtitle}
                    </p>
                  )}
                </div>
                {row.meta && (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {row.meta}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
