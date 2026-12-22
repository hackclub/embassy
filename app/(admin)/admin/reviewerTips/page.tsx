import PageHeader from "@/components/console/page-header";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { loadTipSummary } from "@/lib/services/reviewerTip.service";
import { slackNamesFor, viewerName } from "@/lib/viewerNames";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export default async function ReviewerTipsPage() {
  const actor = await requireAdminPage();
  const canViewNames = hasPIIAccess(actor.role);
  const summary = await loadTipSummary(canViewNames);
  const slackNames = await slackNamesFor(
    summary.latest.map((tip) => tip.user?.slackId),
  );
  const stats = [
    { label: "Stamps tipped", value: summary.totalStamps, big: true },
    { label: "Tips", value: summary.tipCount },
    { label: "People", value: summary.peopleCount },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reviewer tips"
        description="Stamps makers gave to the people who review projects. Nothing is paid out automatically, so share it by hand using this count."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader>
              <CardDescription>{stat.label}</CardDescription>
              <CardTitle
                className={
                  stat.big ? "text-5xl tabular-nums" : "text-3xl tabular-nums"
                }
              >
                {stat.value.toLocaleString("en-US")}
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Latest tips</CardTitle>
          <CardDescription>
            Up to the 100 newest. Times are in UTC.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {summary.latest.length === 0 ? (
            <p className="text-muted-foreground text-sm">No tips yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="py-2 font-semibold">Maker</th>
                  <th className="py-2 text-right font-semibold">Stamps</th>
                  <th className="py-2 text-right font-semibold">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {summary.latest.map((tip) => (
                  <tr key={tip.id}>
                    <td className="py-2">
                      {viewerName(
                        tip.user,
                        slackNames,
                        canViewNames,
                        "Unknown maker",
                      )}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {tip.amount}
                    </td>
                    <td className="text-muted-foreground py-2 text-right">
                      {dateFormat.format(tip.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
