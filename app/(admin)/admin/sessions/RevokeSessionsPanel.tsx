"use client";

import { useActionState } from "react";
import PageHeader from "@/components/console/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { revokeAllSessionsAction } from "./revokeSessions.server";

const CONFIRMATION = "i am sure about this action";

type Props = {
  allowed: boolean;
  operatorEmail: string | null;
  currentEpoch: number;
  currentEpochAt: string | null;
  epochTtlSeconds: number;
};

function dateLabel(iso: string | null): string {
  if (!iso) return "Never";
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(iso));
}

export default function RevokeSessionsPanel({
  allowed,
  operatorEmail,
  currentEpoch,
  currentEpochAt,
  epochTtlSeconds,
}: Props) {
  const [state, formAction, pending] = useActionState(revokeAllSessionsAction, undefined);

  if (!allowed) {
    return (
      <>
        <PageHeader title="Sessions" backHref="/admin" backLabel="Back to overview" />
        <Card>
          <CardHeader>
            <CardTitle>Not available to this account</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Signing out every maker on the platform is limited to one named account.
              This account is not it.
            </p>
          </CardContent>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Sessions"
        description="Sign out every maker and organiser on the platform at once."
        backHref="/admin"
        backLabel="Back to overview"
      />

      <div className="grid max-w-3xl gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Current state</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Last mass sign-out
                </dt>
                <dd className="mt-1 text-sm">{dateLabel(currentEpochAt)}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Expires in
                </dt>
                <dd className="mt-1 text-sm">
                  {epochTtlSeconds > 0
                    ? `${Math.round(epochTtlSeconds / 86400)} days`
                    : "Not set"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Epoch
                </dt>
                <dd className="mt-1 font-mono text-sm">{currentEpoch}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Operator
                </dt>
                <dd className="mt-1 text-sm">{operatorEmail}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sign everybody out</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              This ends every session on the platform. Every maker and organiser is
              returned to sign in on their next request, on every device they are
              signed in on, including you. There is no undo, and nobody is exempt.
            </p>

            <form action={formAction} className="mt-6 grid gap-4">
              <div>
                <label
                  htmlFor="confirmation"
                  className="text-sm font-medium"
                >
                  Type{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">
                    {CONFIRMATION}
                  </code>{" "}
                  to continue
                </label>
                <input
                  id="confirmation"
                  name="confirmation"
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus={false}
                  className="mt-2 w-full border bg-background px-3 py-2 text-sm"
                />
              </div>

              <div>
                <Button
                  type="submit"
                  disabled={pending}
                  variant="destructive"
                  className="rounded-none"
                >
                  {pending ? "Signing everyone out" : "Sign everybody out"}
                </Button>
              </div>

              {state?.error && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {state.error}
                </p>
              )}
              {state?.ok && (
                <p role="status" className="text-sm font-medium text-govuk-green">
                  {state.ok}
                </p>
              )}
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  );
}