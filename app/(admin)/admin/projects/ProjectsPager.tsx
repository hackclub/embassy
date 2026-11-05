import Link from "next/link";
import { Button } from "@/components/ui/button";

export function projectsHref({
  flaggedOnly,
  query,
  pageNumber,
}: {
  flaggedOnly: boolean;
  query: string;
  pageNumber: number;
}) {
  const params = new URLSearchParams();
  if (flaggedOnly) params.set("flagged", "1");
  if (query) params.set("q", query);
  if (pageNumber > 1) params.set("page", String(pageNumber));
  const search = params.toString();
  return search ? `/admin/projects?${search}` : "/admin/projects";
}

export default function ProjectsPager({
  flaggedOnly,
  query,
  pageNumber,
  pageSize,
  totalCount,
}: {
  flaggedOnly: boolean;
  query: string;
  pageNumber: number;
  pageSize: number;
  totalCount: number;
}) {
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  if (pageCount <= 1) return null;

  const linkTo = (target: number) =>
    projectsHref({ flaggedOnly, query, pageNumber: target });

  return (
    <nav
      className="flex items-center justify-between gap-3"
      aria-label="Projects pages"
    >
      {pageNumber > 1 ? (
        <Button
          render={<Link href={linkTo(pageNumber - 1)} />}
          size="sm"
          variant="outline"
        >
          Previous
        </Button>
      ) : (
        <span />
      )}
      <span className="text-sm text-muted-foreground">
        Page {pageNumber} of {pageCount}
      </span>
      {pageNumber < pageCount ? (
        <Button
          render={<Link href={linkTo(pageNumber + 1)} />}
          size="sm"
          variant="outline"
        >
          Next
        </Button>
      ) : (
        <span />
      )}
    </nav>
  );
}
