import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export type WorkQueue = {
  label: string;
  hint: string;
  count: number;
  href: string;
};

export default function WorkQueuesCard({ queues }: { queues: WorkQueue[] }) {
  const waiting = queues.reduce((sum, queue) => sum + queue.count, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Work queues</CardTitle>
        <CardDescription>
          {waiting === 0 ? "Every queue is empty." : `${waiting.toLocaleString("en-GB")} items waiting on someone.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-2">
        <ul role="list">
          {queues.map((queue) => (
            <li key={queue.label}>
              <Link
                href={queue.href}
                className="group flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{queue.label}</p>
                  <p className="truncate text-xs text-muted-foreground">{queue.hint}</p>
                </div>
                <span
                  className={cn(
                    "min-w-8 rounded-md px-2 py-0.5 text-center text-sm font-semibold tabular-nums",
                    queue.count > 0
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {queue.count.toLocaleString("en-GB")}
                </span>
                <ChevronRightIcon className="size-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
