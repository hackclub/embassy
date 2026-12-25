"use client";

import { useActionState, useRef, useState } from "react";
import { BanIcon, CheckIcon, CopyIcon, PlusIcon } from "lucide-react";
import { createMcpTokenAction, revokeMcpTokenAction } from "./actions";
import type { McpTokenFormState } from "./actions";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import {
  ConfirmDialog,
  useConfirmGate,
} from "@/components/console/confirm-action";
import {
  MetaTag,
  StatusPill,
  type StatusTone,
} from "@/components/console/status-pill";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { relativeTime } from "@/lib/date-utils";
import LocalDate, { shortDate, shortDateTime } from "@/components/console/local-date";

const expiryOptions = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "180", label: "180 days" },
  { value: "365", label: "365 days" },
];

export type McpTokenRow = {
  id: string;
  name: string;
  tokenDisplay: string;
  scopes: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  owner: { name: string; email: string | null };
};

type NewToken = {
  plaintext: string;
  name: string;
  scopes: string[];
  expiresAt: string;
};

function tokenStatus(token: McpTokenRow): { label: string; tone: StatusTone } {
  if (token.revokedAt) return { label: "Revoked", tone: "neutral" };
  if (token.expiresAt && new Date(token.expiresAt).getTime() <= Date.now()) {
    return { label: "Expired", tone: "warning" };
  }
  return { label: "Active", tone: "success" };
}

export default function McpTokenPanel({
  tokens,
  isSuperadmin,
}: {
  tokens: McpTokenRow[];
  isSuperadmin: boolean;
}) {
  const [state, formAction, pending] = useActionState<
    McpTokenFormState,
    FormData
  >(createMcpTokenAction, undefined);

  return (
    <div className="space-y-6">
      {state?.token && <NewTokenCard token={state.token} />}

      <Card>
        <CardHeader>
          <CardTitle>Manual bearer tokens</CardTitle>
          <CardDescription>
            OAuth is the normal path. Use a manual token only for clients that
            cannot complete OAuth. Tokens belong to you; superadmins see every
            token here.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={formAction} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Name"
                htmlFor="mcp-token-name"
                description="So you can tell clients apart later."
              >
                <Input
                  id="mcp-token-name"
                  name="name"
                  required
                  minLength={2}
                  maxLength={60}
                  placeholder="Claude Desktop"
                />
              </Field>
              <Field label="Expires in">
                <SelectField
                  name="expiresInDays"
                  aria-label="Expires in"
                  options={expiryOptions}
                  defaultValue="30"
                />
              </Field>
            </div>

            <label className="flex items-start gap-2 text-sm font-medium">
              <input
                type="checkbox"
                name="canWrite"
                className="mt-0.5 size-4 accent-govuk-black"
              />
              <span>
                Allow writes (admin:write)
                <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                  Without this the token is read-only. A write token can change
                  the shop.
                </span>
              </span>
            </label>

            {state?.error && <FormAlerts error={state.error} />}

            <Button type="submit" disabled={pending}>
              <PlusIcon aria-hidden="true" />
              {pending ? "Minting…" : "Mint token"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Tokens</h2>
        {tokens.length === 0 ? (
          <p className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
            No tokens yet. Mint one above.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-9">Name</TableHead>
                  {isSuperadmin && <TableHead className="h-9">Owner</TableHead>}
                  <TableHead className="h-9">Token</TableHead>
                  <TableHead className="h-9">Scopes</TableHead>
                  <TableHead className="h-9">Expires</TableHead>
                  <TableHead className="h-9">Last used</TableHead>
                  <TableHead className="h-9">Status</TableHead>
                  <TableHead className="h-9 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tokens.map((token) => (
                  <TokenRow
                    key={token.id}
                    token={token}
                    isSuperadmin={isSuperadmin}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}

function NewTokenCard({ token }: { token: NewToken }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(token.plaintext);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  }

  return (
    <Card className="border border-status-success-border">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <h3>Copy this token now</h3>
          <StatusPill tone="success">Shown once</StatusPill>
        </CardTitle>
        <CardDescription>
          “{token.name}” is ready. This is the only time the full token is
          displayed; it cannot be retrieved later.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            readOnly
            value={token.plaintext}
            aria-label="New MCP token"
            className="font-mono"
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button
            type="button"
            variant="outline"
            onClick={copy}
            className="sm:w-auto"
          >
            {copied ? (
              <CheckIcon aria-hidden="true" />
            ) : (
              <CopyIcon aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>

        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Scopes
            </dt>
            <dd className="mt-1 font-mono text-xs">
              {token.scopes.join(", ")}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Expires
            </dt>
            <dd className="mt-1"><LocalDate value={token.expiresAt} options={shortDateTime} /></dd>
          </div>
        </dl>

        <p className="text-sm font-medium text-status-success-fg">
          Store it somewhere safe. If you lose it, revoke the token and mint a
          new one.
        </p>
      </CardContent>
    </Card>
  );
}

function TokenRow({
  token,
  isSuperadmin,
}: {
  token: McpTokenRow;
  isSuperadmin: boolean;
}) {
  const status = tokenStatus(token);
  const canRevoke = status.label === "Active";

  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{token.name}</div>
        <div className="text-xs text-muted-foreground">
          Created <LocalDate value={token.createdAt} options={shortDate} />
        </div>
      </TableCell>
      {isSuperadmin && (
        <TableCell>
          <div>{token.owner.name}</div>
          {token.owner.email && (
            <div className="text-xs text-muted-foreground">
              {token.owner.email}
            </div>
          )}
        </TableCell>
      )}
      <TableCell>
        <code className="font-mono text-xs">mcp_…{token.tokenDisplay}</code>
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-1">
          {token.scopes.map((scope) => (
            <MetaTag key={scope}>{scope}</MetaTag>
          ))}
        </div>
      </TableCell>
      <TableCell className="text-sm">
        {token.expiresAt ? (
          <LocalDate value={token.expiresAt} options={shortDate} />
        ) : (
          "Never"
        )}
      </TableCell>
      <TableCell className="text-sm">
        {token.lastUsedAt ? relativeTime(token.lastUsedAt) : "Never"}
      </TableCell>
      <TableCell>
        <StatusPill tone={status.tone}>{status.label}</StatusPill>
      </TableCell>
      <TableCell className="text-right">
        {canRevoke ? (
          <RevokeToken token={token} />
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
      </TableCell>
    </TableRow>
  );
}

function RevokeToken({ token }: { token: McpTokenRow }) {
  const [state, formAction, pending] = useActionState<
    McpTokenFormState,
    FormData
  >(revokeMcpTokenAction, undefined);
  const confirm = useConfirmGate(state);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <div className="flex flex-col items-end gap-1">
      <form ref={formRef} action={formAction} className="hidden">
        <input type="hidden" name="tokenId" value={token.id} />
      </form>
      <Button
        type="button"
        variant="destructive"
        size="sm"
        disabled={pending}
        onClick={confirm.request}
      >
        <BanIcon aria-hidden="true" />
        {pending ? "Revoking…" : "Revoke"}
      </Button>
      {state?.error && (
        <p className="max-w-48 text-right text-xs whitespace-normal text-destructive">
          {state.error}
        </p>
      )}
      <ConfirmDialog
        open={confirm.open}
        onOpenChange={(next) => (next ? confirm.request() : confirm.dismiss())}
        title={`Revoke ${token.name}?`}
        description="Clients using this token lose access immediately. This can't be undone."
        confirmLabel="Revoke token"
        pendingLabel="Revoking…"
        pending={pending}
        destructive
        onConfirm={() => formRef.current?.requestSubmit()}
      />
    </div>
  );
}
