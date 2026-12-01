import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import {
  getDrawForReview,
  getLatestDraft,
} from "@/lib/services/raffle.service";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import PageHeader from "@/components/console/page-header";
import {
  DrawRaffleButton,
  DiscardDrawButton,
  PublishDrawButton,
} from "./RaffleClient";

type EntryView = { userId: string; name: string; tickets: number };

function parseEntries(value: unknown): EntryView[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const record = entry as Record<string, unknown>;
    if (
      typeof record.userId !== "string" ||
      typeof record.name !== "string" ||
      typeof record.tickets !== "number"
    ) {
      return [];
    }
    return [
      { userId: record.userId, name: record.name, tickets: record.tickets },
    ];
  });
}

function formatHours(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatDate(value: Date): string {
  return value.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default async function RafflePage() {
  const actor = await requireAdminPage();
  const canViewNames = hasPIIAccess(actor.role);
  const [draft, history] = await Promise.all([
    getLatestDraft(),
    prisma.raffleDraw.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      include: {
        createdBy: { select: { ...nameSelectFor(canViewNames), email: true } },
      },
    }),
  ]);
  const review = draft ? await getDrawForReview(draft.id, canViewNames) : null;
  const slackNames = await slackNamesFor([
    review?.draw.createdBy.slackId,
    ...history.map((draw) => draw.createdBy.slackId),
  ]);
  const draftAuthor = review
    ? viewerName(review.draw.createdBy, slackNames, canViewNames, "an admin")
    : "";

  const entries = review ? parseEntries(review.draw.entries) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Streak raffle"
        description={`One ticket per active streak day (${STREAK_DAY_SECONDS / 3600}h or more across linked Hackatime projects). A draw stores an unpublished draft, verify the winner's Hackatime days below, then publish to show them on the leaderboard.`}
      />

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Run raffle</CardTitle>
              <CardDescription>
                Draws a weighted winner from everyone holding an active streak
                right now. Blocked while a draft awaits review.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DrawRaffleButton />
            </CardContent>
          </Card>

          {review && (
            <Card className="border border-govuk-black">
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Draft awaiting review</CardTitle>
                  <Badge variant="outline">unpublished</Badge>
                </div>
                <CardDescription>
                  Drawn {formatDate(review.draw.createdAt)} by {draftAuthor} ·
                  ticket {review.draw.winningTicket} of{" "}
                  {review.draw.totalTickets} · winner held{" "}
                  {review.draw.winnerTickets} tickets.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {review.winner ? (
                  <div className="rounded-lg border-govuk-border border p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-lg font-bold">
                        {review.draw.winnerName}
                      </p>
                      <Link
                        href={`/admin/users/${review.winner.id}`}
                        className="text-sm underline underline-offset-4"
                      >
                        Open maker in Users &amp; roles
                      </Link>
                    </div>
                    <dl className="mt-3 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">Email</dt>
                        <dd className="font-mono text-xs">
                          {review.winner.email ?? "Not set"}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">Slack ID</dt>
                        <dd className="font-mono text-xs">
                          {review.winner.slackId ?? "not linked"}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">Hackatime</dt>
                        <dd className="font-mono text-xs">
                          {review.winner.hackatimeUid
                            ? `linked ${formatDate(review.winner.hackatimeLinkedAt ?? review.winner.createdAt)}`
                            : "not linked"}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">Account since</dt>
                        <dd className="font-mono text-xs">
                          {formatDate(review.winner.createdAt)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : (
                  <p className="text-sm text-destructive">
                    The winning account no longer exists Not set discard this
                    draft.
                  </p>
                )}

                <div>
                  <h3 className="mb-2 text-sm font-bold uppercase tracking-wide">
                    Recent Hackatime days ({review.days.length})
                  </h3>
                  {review.days.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No Hackatime days synced for this maker yet.
                    </p>
                  ) : (
                    <ol className="divide-y rounded-lg border-govuk-border border">
                      {review.days.map((day) => (
                        <li
                          key={day.day}
                          className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3"
                        >
                          <p className="font-mono text-sm">{day.day}</p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {formatHours(day.seconds)}
                            {day.seconds >= STREAK_DAY_SECONDS
                              ? " · qualifies"
                              : ""}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                {entries.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-sm font-semibold">
                      Draw weights ({entries.length} makers,{" "}
                      {review.draw.totalTickets} tickets)
                    </summary>
                    <ol className="mt-2 max-h-64 divide-y overflow-y-auto rounded-lg border-govuk-border border">
                      {entries.map((entry) => (
                        <li
                          key={entry.userId}
                          className="flex items-center justify-between gap-4 px-4 py-1.5 text-sm"
                        >
                          <span
                            className={
                              entry.userId === review.draw.winnerId
                                ? "font-bold"
                                : undefined
                            }
                          >
                            {entry.name}
                            {entry.userId === review.draw.winnerId
                              ? " ← winner"
                              : ""}
                          </span>
                          <span className="font-mono text-xs">
                            {entry.tickets} ticket
                            {entry.tickets === 1 ? "" : "s"}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}

                <div className="flex flex-wrap gap-2">
                  <PublishDrawButton id={review.draw.id} />
                  <DiscardDrawButton id={review.draw.id} />
                </div>
              </CardContent>
            </Card>
          )}
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Draw history</CardTitle>
            <CardDescription>
              Published draws appear on the leaderboard page.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No draws yet Not set run the raffle above.
              </p>
            ) : (
              <ol className="divide-y">
                {history.map((draw) => (
                  <li
                    key={draw.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <p>
                      <span className="font-bold">{draw.winnerName}</span>{" "}
                      <span className="text-muted-foreground">
                        · {draw.winnerTickets} tickets of {draw.totalTickets} ·{" "}
                        {formatDate(draw.createdAt)}
                      </span>
                    </p>
                    {draw.publishedAt ? (
                      <Badge>published {formatDate(draw.publishedAt)}</Badge>
                    ) : (
                      <Badge variant="outline">draft</Badge>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
