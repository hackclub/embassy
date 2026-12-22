import { Button } from "@/components/ui/button";

export default function OutdatedPage() {
  return (
    <div className="px-4 py-16 text-center font-polysans" role="alert">
      <h1 className="font-pixel-hackers text-3xl leading-tight">Embassy was just updated</h1>
      <p className="mx-auto mt-4 max-w-md text-govuk-text-muted">
        Refresh the page to get the new version, then try again.
      </p>
      <Button onClick={() => window.location.reload()} className="mt-8">
        Refresh
      </Button>
    </div>
  );
}
