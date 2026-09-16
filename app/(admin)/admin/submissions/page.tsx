import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { redirect } from "next/navigation";
import { creditsForHours } from "@/lib/helpers";
import PageHeader from "@/components/console/page-header";
import StatusBadge from "@/components/console/status-badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { StatusVariant } from "@/components/console/status-variant";

const statusVariant: Record<string, StatusVariant> = {
  SUBMITTED: "pending",
  ACCEPTED: "delivered",
  REJECTED: "default",
  DRAFT: "default",
};

export default async function AdminSubmissionsPage() {
  const user = await getCurrentUserWithRole();
  if (!user || !hasRole(user.role, "ADMIN")) redirect("/admin");

  const submissions = await prisma.submission.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { name: true, email: true } },
      _count: { select: { votes: true } },
    },
  });

  return (
    <>
      <PageHeader
        title="Submissions"
        description="Review project submissions and award credits."
      />

      {submissions.length === 0 ? (
        <p className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
          No submissions yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-9">Project</TableHead>
                <TableHead className="h-9">Participant</TableHead>
                <TableHead className="h-9">Tracked time</TableHead>
                <TableHead className="h-9">Votes</TableHead>
                <TableHead className="h-9">Status</TableHead>
                <TableHead className="h-9">Submitted</TableHead>
                <TableHead className="h-9" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {submissions.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="max-w-64">
                    <span className="block truncate font-medium">
                      {s.title}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {s.user?.name ?? s.user?.email ?? "Unknown"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {s.hackatimeHours !== null ? (
                      <>
                        ~{s.hackatimeHours}h →{" "}
                        {creditsForHours(s.hackatimeHours)} credits
                      </>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {s._count.votes}
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      variant={statusVariant[s.status] ?? "default"}
                      label={
                        s.status.charAt(0) + s.status.slice(1).toLowerCase()
                      }
                    />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {new Intl.DateTimeFormat("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }).format(s.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      render={<Link href={`/admin/submissions/${s.id}`} />}
                    >
                      Review
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
