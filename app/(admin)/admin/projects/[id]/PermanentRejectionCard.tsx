"use client";

import { useActionState } from "react";
import { BanIcon } from "lucide-react";
import {
  liftPermanentRejectionAction,
  permanentlyRejectProjectAction,
} from "@/app/actions/admin-projects";
import type { AdminFormState } from "@/app/actions/admin";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function PermanentRejectionCard({
  projectId,
  rejectedAt,
  rejectedReason,
}: {
  projectId: string;
  rejectedAt: string | null;
  rejectedReason: string | null;
}) {
  const [rejectState, rejectAction, rejecting] = useActionState<
    AdminFormState,
    FormData
  >(permanentlyRejectProjectAction, undefined);
  const [liftState, liftAction, lifting] = useActionState<
    AdminFormState,
    FormData
  >(liftPermanentRejectionAction, undefined);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Permanent rejection</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          For a project shipped again without real new work. It can never be
          shipped again, anything waiting for review is rejected, and the
          maker sees your reason. Credits already paid stay paid.
        </p>

        {rejectedAt ? (
          <>
            <p className="text-sm">
              Permanently rejected{" "}
              {new Date(rejectedAt).toLocaleString("en-GB")}
              {rejectedReason ? ` (${rejectedReason})` : ""}
            </p>
            <form action={liftAction}>
              <input type="hidden" name="id" value={projectId} />
              <Button type="submit" variant="outline" disabled={lifting}>
                {lifting ? "Lifting…" : "Lift permanent rejection"}
              </Button>
            </form>
          </>
        ) : (
          <form action={rejectAction} className="space-y-2">
            <input type="hidden" name="id" value={projectId} />
            <div className="space-y-1.5">
              <Label htmlFor="permanent-reject-reason">
                Reason (shown to the maker)
              </Label>
              <Input
                id="permanent-reject-reason"
                name="reason"
                placeholder="What was missing?"
                maxLength={500}
                required
              />
            </div>
            <Button type="submit" variant="destructive" disabled={rejecting}>
              <BanIcon />
              {rejecting ? "Rejecting…" : "Permanently reject"}
            </Button>
          </form>
        )}
        <FormAlerts error={rejectState?.error} ok={rejectState?.ok} />
        <FormAlerts error={liftState?.error} ok={liftState?.ok} />
      </CardContent>
    </Card>
  );
}
