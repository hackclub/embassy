"use client";

import { useActionState, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  RefreshCwIcon,
} from "lucide-react";
import { regenerateApiKeyAction } from "@/app/actions/org";
import FormAlerts from "@/components/console/form-alerts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export default function ApiIntegrationPanel({
  orgId,
  yswsId,
  apiKeyDisplay,
  yswsName,
}: {
  orgId: string;
  yswsId: string | null;
  apiKeyDisplay: string | null;
  yswsName?: string | null;
}) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [state, formAction, pending] = useActionState(
    regenerateApiKeyAction,
    undefined,
  );

  const shown = apiKeyDisplay
    ? revealed
      ? "wom_" + apiKeyDisplay.padStart(4, "•")
      : "wom_" + "•".repeat(24)
    : "";
  // regenerate returns the one-time full key in state.ok
  const fullKey = typeof state?.ok === "string" ? state.ok : null;

  async function copy() {
    if (!fullKey) return;
    try {
      await navigator.clipboard.writeText(fullKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API can be unavailable in non-secure contexts.
    }
  }

  const curl = fullKey
    ? `curl -X POST https://<your-domain>/api/orders \\
  -H "Authorization: Bearer ${fullKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"recipientName": "Jane Doe", "recipientEmail": "jane@example.com", "note": "Spring event"}'`
    : "Generate an API key first.";

  const script = fullKey
    ? `// On your YSWS shop checkout:
const key = "${fullKey}";

const res = await fetch("https://<your-domain>/api/orders", {
  method: "POST",
  headers: {
    "Authorization": \`Bearer \${key}\`,
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    recipientName: "Jane Doe",
    recipientEmail: "jane@example.com",
    note: "Shop order"
  })
});
const json = await res.json();
console.log(json.order); // the created PASSPORT order`
    : "Generate an API key first.";

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>API integration</CardTitle>
        <CardDescription>
          Order passports straight from your YSWS shop. Each order requires a
          recipient.
        </CardDescription>
        {yswsName && (
          <CardAction>
            <Badge variant="secondary" className="font-normal normal-case">
              {yswsName}
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-lg border bg-muted/40 px-3 py-2 font-mono text-sm break-all">
            {fullKey ?? (shown || "No key yet — generate one below.")}
          </code>
          {!fullKey && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRevealed((v) => !v)}
              disabled={!apiKeyDisplay}
              aria-label={revealed ? "Hide key" : "Reveal key"}
            >
              {revealed ? <EyeOffIcon /> : <EyeIcon />}
              {revealed ? "Hide" : "Reveal"}
            </Button>
          )}
          {fullKey && (
            <Button type="button" size="sm" variant="outline" onClick={copy}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? "Copied" : "Copy"}
            </Button>
          )}
        </div>

        <Tabs defaultValue="curl">
          <TabsList>
            <TabsTrigger value="curl">cURL</TabsTrigger>
            <TabsTrigger value="js">JavaScript</TabsTrigger>
          </TabsList>
          <TabsContent value="curl">
            <pre className="overflow-x-auto rounded-lg bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-100">
              {curl}
            </pre>
          </TabsContent>
          <TabsContent value="js">
            <pre className="overflow-x-auto rounded-lg bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-100">
              {script}
            </pre>
          </TabsContent>
        </Tabs>
        <p className="text-xs text-muted-foreground">
          You can also pass the key as an{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono">
            x-api-key
          </code>{" "}
          header.
        </p>

        {state?.error && (
          <FormAlerts error={state.error} />
        )}
        {fullKey && (
          <p className="text-sm font-medium text-emerald-700">
            New key generated — the full key is shown once above. Copy it now;
            it can only be replaced, not retrieved, later.
          </p>
        )}
        <form
          action={formAction}
          className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"
        >
          <input type="hidden" name="orgId" value={orgId} />
          {yswsId && <input type="hidden" name="yswsId" value={yswsId} />}
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            Regenerating instantly invalidates the old key.
          </p>
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            <RefreshCwIcon />
            {pending ? "Regenerating…" : "Regenerate key"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
