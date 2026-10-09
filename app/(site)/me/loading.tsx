import MeTabs from "./MeTabs";

export default function Loading() {
  return (
    <>
      <MeTabs tone="cream" />
      <div className="mx-auto mt-10 max-w-7xl" aria-busy="true">
        <p className="sr-only" role="status">
          Loading
        </p>
        <div className="mb-8 space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-sm bg-govuk-grey-2" />
          <div className="h-4 w-full max-w-lg animate-pulse rounded-sm bg-govuk-grey-2" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-48 animate-pulse rounded-lg bg-govuk-grey-1" />
          ))}
        </div>
      </div>
    </>
  );
}
