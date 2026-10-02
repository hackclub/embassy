import { Skeleton } from "@/components/ui/skeleton";

/**
 * Route-level loading state. Mirrors the queue's shape so the page doesn't
 * reflow when the data lands.
 */
export default function FulfillmentLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-[5.5rem] rounded-lg" />
        ))}
      </div>

      <Skeleton className="h-8 w-80 max-w-full rounded-lg" />

      <div className="rounded-lg border">
        <div className="flex items-center gap-2 border-b p-3">
          <Skeleton className="h-8 w-72 max-w-full" />
          <Skeleton className="h-8 w-40" />
        </div>
        <div className="divide-y">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 p-2">
              <Skeleton className="size-4 rounded" />
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-3 w-32" />
              <Skeleton className="ml-auto h-3 w-16" />
              <Skeleton className="h-6 w-28 rounded-md" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
