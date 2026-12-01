"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { decideOAuthAction } from "./actions";
import type { ConsentState } from "./actions";

export interface ConsentFormProps {
  clientName: string;
  redirectUri: string;
  scopes: string[];
  responseType: string;
  clientId: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state: string | null;
  resource: string;
  scope: string;
}

function scopeLabel(scope: string): string {
  if (scope === "admin:write") {
    return "Change shop items, including prices, stock and visibility";
  }
  return "Read admin data: projects, journals, users, credits and orders";
}

function redirectHost(redirectUri: string): string {
  try {
    return new URL(redirectUri).host || redirectUri;
  } catch {
    return redirectUri;
  }
}

export default function ConsentForm(props: ConsentFormProps) {
  const [state, formAction, pending] = useActionState<ConsentState, FormData>(
    decideOAuthAction,
    undefined,
  );

  return (
    <Card className="mx-auto w-full max-w-lg">
      <CardHeader>
        <CardTitle>Authorize {props.clientName}?</CardTitle>
        <CardDescription>
          This app will be able to use the Embassy admin MCP as you. Only
          continue if you started this connection.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-1 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2">
          <p className="text-sm font-medium">
            Access will be sent to{" "}
            <span className="break-all font-mono">{redirectHost(props.redirectUri)}</span>
          </p>
          <p className="text-sm text-muted-foreground">
            This app is unverified. Anyone can register an app under any name, so
            trust the address above, not the name.
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">It will redirect to</p>
          <p className="break-all rounded-md bg-muted px-3 py-2 font-mono text-xs">
            {props.redirectUri}
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Permissions</p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {props.scopes.map((scope) => (
              <li key={scope}>{scopeLabel(scope)}</li>
            ))}
          </ul>
        </div>

        {state?.error && (
          <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {state.error}
          </p>
        )}

        <form action={formAction} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="hidden"
            name="response_type"
            value={props.responseType}
          />
          <input type="hidden" name="client_id" value={props.clientId} />
          <input type="hidden" name="redirect_uri" value={props.redirectUri} />
          <input
            type="hidden"
            name="code_challenge"
            value={props.codeChallenge}
          />
          <input
            type="hidden"
            name="code_challenge_method"
            value={props.codeChallengeMethod}
          />
          {props.state && (
            <input type="hidden" name="state" value={props.state} />
          )}
          <input type="hidden" name="resource" value={props.resource} />
          <input type="hidden" name="scope" value={props.scope} />
          <Button
            type="submit"
            name="decision"
            value="approve"
            disabled={pending}
            className="flex-1"
          >
            Allow access
          </Button>
          <Button
            type="submit"
            name="decision"
            value="deny"
            variant="outline"
            disabled={pending}
            className="flex-1"
          >
            Cancel
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
