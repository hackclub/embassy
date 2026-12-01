"use client";

import { useState, useSyncExternalStore } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  budgetReadTools,
  budgetWriteTools,
  pricingTools,
  readTools,
  writeTools,
} from "./mcpTools";
import type { ToolInfo } from "./mcpTools";

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {}
  }

  return { copied, copy };
}

function CopyButton({
  label,
  copied,
  onCopy,
}: {
  label: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onCopy}>
      {copied ? (
        <CheckIcon aria-hidden="true" />
      ) : (
        <CopyIcon aria-hidden="true" />
      )}
      {copied ? "Copied" : label}
    </Button>
  );
}

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs whitespace-pre-wrap break-all">
      {children}
    </pre>
  );
}

function subscribeToOrigin() {
  return () => {};
}

function getOrigin() {
  return window.location.origin;
}

function getServerOrigin() {
  return "";
}

function ToolTable({ tools }: { tools: ToolInfo[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="h-9 w-56">Tool</TableHead>
            <TableHead className="h-9">Returns</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tools.map((tool) => (
            <TableRow key={tool.name}>
              <TableCell>
                <code className="font-mono text-xs">{tool.name}</code>
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {tool.description}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export default function McpSetupPanel() {
  const origin = useSyncExternalStore(
    subscribeToOrigin,
    getOrigin,
    getServerOrigin,
  );
  const { copied, copy } = useCopy();

  const endpoint = origin ? `${origin}/api/mcp` : "/api/mcp";
  const discovery = origin
    ? `${origin}/.well-known/oauth-protected-resource/api/mcp`
    : "/.well-known/oauth-protected-resource/api/mcp";
  const issuer = origin || "https://your-embassy-host";
  const claudeCommand = `claude mcp add embassy --transport http ${endpoint}`;
  const clientConfig = JSON.stringify(
    {
      mcpServers: {
        embassy: {
          type: "http",
          url: endpoint,
        },
      },
    },
    null,
    2,
  );
  const agentBrief = `You are connected to the Embassy admin MCP.

Endpoint: ${endpoint}
Transport: Streamable HTTP
Auth: OAuth with admin:read and admin:write

Start with whoami. Read before you write. The write tools can create, update,
hide, restock, price, and delete shop items, and manage the program budget.
Call list_shop_pricing to see every price and regional override at once, and use
bulk_update_shop_prices with dryRun before a large change. Check list_shop_orders
before deleting anything, and confirm destructive changes with the human first.
Write tools return before and after values; report every id and value you change. Never ask the human to paste a bearer token into this chat.`;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Connect an agent with OAuth</CardTitle>
          <CardDescription>
            Add the endpoint as a Streamable HTTP server. Your client discovers
            the OAuth server, opens a browser, and asks you to approve access as
            an admin. No token to paste.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                MCP endpoint
              </p>
              <CodeBlock>{endpoint}</CodeBlock>
              <CopyButton
                label="Copy endpoint"
                copied={copied === "endpoint"}
                onCopy={() => copy("endpoint", endpoint)}
              />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Protected resource metadata
              </p>
              <CodeBlock>{discovery}</CodeBlock>
              <CopyButton
                label="Copy discovery URL"
                copied={copied === "discovery"}
                onCopy={() => copy("discovery", discovery)}
              />
            </div>
          </div>

          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              Add the MCP endpoint to your client as a Streamable HTTP server.
            </li>
            <li>
              The client opens a browser and sends you to Hack Club sign-in.
            </li>
            <li>
              Sign in with an admin account and approve the requested
              permissions.
            </li>
            <li>
              Return to the client. It now has a short-lived access token and a
              rotating refresh token.
            </li>
          </ol>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Claude Code</p>
              <CopyButton
                label="Copy command"
                copied={copied === "claude"}
                onCopy={() => copy("claude", claudeCommand)}
              />
            </div>
            <CodeBlock>{claudeCommand}</CodeBlock>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">JSON config</p>
              <CopyButton
                label="Copy JSON"
                copied={copied === "json"}
                onCopy={() => copy("json", clientConfig)}
              />
            </div>
            <CodeBlock>{clientConfig}</CodeBlock>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">
              If your client asks for OAuth settings manually
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  Authorization server metadata
                </p>
                <CodeBlock>
                  {`${issuer}/.well-known/oauth-authorization-server`}
                </CodeBlock>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  Authorization endpoint
                </p>
                <CodeBlock>{`${issuer}/oauth/authorize`}</CodeBlock>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Token endpoint</p>
                <CodeBlock>{`${issuer}/api/oauth/token`}</CodeBlock>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Scopes</p>
                <CodeBlock>admin:read admin:write</CodeBlock>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Agent brief</p>
              <CopyButton
                label="Copy brief"
                copied={copied === "brief"}
                onCopy={() => copy("brief", agentBrief)}
              />
            </div>
            <CodeBlock>{agentBrief}</CodeBlock>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Read tools</CardTitle>
          <CardDescription>
            Every OAuth grant includes <code>admin:read</code>. Lists return{" "}
            <code>{"{ items, total, hasMore, limit, offset }"}</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ToolTable tools={readTools} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Budget read tools</CardTitle>
          <CardDescription>Amounts are in cents. Only a superadmin owner can use them.</CardDescription>
        </CardHeader>
        <CardContent>
          <ToolTable tools={budgetReadTools} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Shop write tools</CardTitle>
          <CardDescription>
            Only registered when the grant has <code>admin:write</code>. Deletes
            are superadmin-only and refuse items that already have orders.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ToolTable tools={writeTools} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pricing write tools</CardTitle>
          <CardDescription>
            Regions are us, ca, gb, eu, in, au, and other. Prices are whole credits and
            never negative.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ToolTable tools={pricingTools} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Budget write tools</CardTitle>
          <CardDescription>
            Superadmin only. Every change is audited and returns before and after values.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ToolTable tools={budgetWriteTools} />
        </CardContent>
      </Card>
    </div>
  );
}
