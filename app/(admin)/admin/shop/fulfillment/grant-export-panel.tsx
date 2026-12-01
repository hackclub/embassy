"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DownloadIcon, LockIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { GrantExportRow } from "@/lib/services/grant-export.service";

async function exportFailure(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string; issues?: string[] };
    if (body.issues?.length) {
      return `Nothing was exported. ${body.issues.length} row${
        body.issues.length === 1 ? " has" : "s have"
      } a problem:\n\n${body.issues.join("\n")}`;
    }
    if (body.error) return body.error;
  } catch {
    // not json, so the status message below is all we have
  }
  return `Export failed (${response.status}).`;
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function GrantExportPanel({
  rows,
  canExport,
}: {
  rows: GrantExportRow[];
  canExport: boolean;
}) {
  const router = useRouter();
  const [markFulfilled, setMarkFulfilled] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalCents = rows.reduce((sum, row) => sum + row.amountCents, 0);

  async function download() {
    setPending(true);
    setError(null);
    try {
      const form = new FormData();
      if (markFulfilled) form.set("markFulfilled", "1");
      const response = await fetch("/admin/grants/export", { method: "POST", body: form });
      if (!response.ok) {
        setError(await exportFailure(response));
        return;
      }
      saveBlob(await response.blob(), `card_grants_${new Date().toISOString().slice(0, 10)}.csv`);
      if (markFulfilled) router.refresh();
    } catch {
      setError("Something went wrong while exporting. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>Card grant export</CardTitle>
        <CardDescription>
          {!canExport
            ? "Grant prizes and orders sent as a grant go out together in one HCB export."
            : rows.length === 0
              ? "Nothing to export. Grant prizes and orders sent as a grant land here."
              : `$${(totalCents / 100).toFixed(2)} across ${rows.length} card grant${
                rows.length === 1 ? "" : "s"
              }. One card per person and purpose.`}
        </CardDescription>
        {canExport && (
          <CardAction>
          <Badge variant={rows.length > 0 ? "default" : "secondary"}>
            {rows.length} row{rows.length === 1 ? "" : "s"}
          </Badge>
          </CardAction>
        )}
      </CardHeader>

      {rows.length > 0 && (
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Purpose</TableHead>
                <TableHead className="text-right">Orders</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={`${row.email}-${row.purpose}`}>
                  <TableCell>{row.email}</TableCell>
                  <TableCell>{row.purpose}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.orderIds.length}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    ${(row.amountCents / 100).toFixed(2)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      )}

      <CardFooter className="flex flex-col items-start gap-3 border-t">
        {error && (
          <Alert variant="destructive">
            <AlertTitle>Export failed</AlertTitle>
            <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
          </Alert>
        )}
        {canExport ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id="grant-mark-fulfilled"
                checked={markFulfilled}
                onCheckedChange={(checked) => setMarkFulfilled(checked === true)}
              />
              <Label htmlFor="grant-mark-fulfilled" className="font-normal">
                Mark exported orders fulfilled
              </Label>
            </div>
            <Button type="button" disabled={rows.length === 0 || pending} onClick={download}>
              <DownloadIcon aria-hidden="true" />
              {pending ? "Exporting…" : "Download HCB CSV"}
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LockIcon aria-hidden="true" className="size-4" />
            Only superadmins can export grants.
          </p>
        )}
      </CardFooter>
    </Card>
  );
}
