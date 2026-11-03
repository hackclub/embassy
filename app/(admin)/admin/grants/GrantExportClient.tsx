"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DownloadIcon } from "lucide-react";
import PageHeader from "@/components/console/page-header";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { StatusPill } from "@/components/console/status-pill";

export type GrantRow = {
  email: string;
  amountCents: number;
  purpose: string;
  quantity: number;
  orderIds: string[];
};

export default function GrantExportClient({ rows }: { rows: GrantRow[] }) {
  const router = useRouter();
  const [markFulfilled, setMarkFulfilled] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = rows.reduce((sum, row) => sum + row.amountCents, 0);
  const rowCount = rows.length;

  async function download() {
    setPending(true);
    setError(null);
    try {
      const form = new FormData();
      if (markFulfilled) form.set("markFulfilled", "1");
      const res = await fetch("/admin/grants/export", {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        let message = `Export failed (${res.status}).`;
        try {
          const body = (await res.json()) as { error?: string; issues?: string[] };
          if (body.issues?.length) {
            message = `Nothing was exported. ${body.issues.length} row${
              body.issues.length === 1 ? " has" : "s have"
            } a problem:\n\n${body.issues.join("\n")}`;
          } else if (body.error) {
            message = body.error;
          }
        } catch {
          // keep the status-based fallback message
        }
        setError(message);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `card_grants_${new Date()
        .toISOString()
        .slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      if (markFulfilled) router.refresh();
    } catch {
      setError("Something went wrong while exporting. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Card grants"
        description="Exports the HCB bulk card grant CSV for fulfilled grant orders."
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <h2 className="text-base">Exportable grants</h2>
            <StatusPill tone={rowCount > 0 ? "success" : "neutral"}>
              {rowCount} row{rowCount === 1 ? "" : "s"}
            </StatusPill>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            {rowCount === 0
              ? "No pending grant orders. Fulfill a grant order in the shop to make it appear here."
              : `Total ${total / 100} USD across ${rowCount} card grant${
                  rowCount === 1 ? "" : "s"
                }. Same person and purpose are stacked into one card. Download and upload the CSV to Hack Club Bank.`}
          </p>

          {rowCount > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-4 font-medium">#</th>
                    <th className="py-2 pr-4 font-medium">Email</th>
                    <th className="py-2 pr-4 font-medium">Purpose</th>
                    <th className="py-2 pr-4 font-medium">Amount</th>
                    <th className="py-2 font-medium">Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr
                      key={`${row.email}-${row.purpose}-${index}`}
                      className="border-b last:border-0"
                    >
                      <td className="py-2 pr-4 text-muted-foreground">
                        {index + 1}
                      </td>
                      <td className="py-2 pr-4">{row.email}</td>
                      <td className="py-2 pr-4">{row.purpose}</td>
                      <td className="py-2 pr-4">
                        ${(row.amountCents / 100).toFixed(2)}
                      </td>
                      <td className="py-2">{row.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <label className="mt-4 flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={markFulfilled}
              onChange={(event) => setMarkFulfilled(event.target.checked)}
              className="size-4 accent-govuk-black"
            />
            Mark exported orders as fulfilled
          </label>

          <p className="mt-1 text-xs text-muted-foreground">
            When checked, exported orders are marked fulfilled and disappear
            from this list. Leave unchecked to keep them pending.
          </p>

          {error && (
            <pre className="mt-3 whitespace-pre-wrap rounded-md border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </pre>
          )}

          <Button
            type="button"
            className="mt-4"
            disabled={rowCount === 0 || pending}
            onClick={download}
          >
            <DownloadIcon aria-hidden="true" />
            {pending ? "Loading…" : "Download CSV"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
