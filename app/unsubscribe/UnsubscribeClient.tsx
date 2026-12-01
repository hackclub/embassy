"use client";

import { useEffect, useRef, useState } from "react";
import { resubscribeAction, unsubscribeAction } from "./actions";

type State = "working" | "off" | "on" | "error";

export default function UnsubscribeClient({ initiallyOff }: { initiallyOff: boolean }) {
  const [state, setState] = useState<State>(initiallyOff ? "off" : "working");
  const [busy, setBusy] = useState(false);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current || initiallyOff) return;
    ran.current = true;
    unsubscribeAction()
      .then((result) => setState(result.ok ? "off" : "error"))
      .catch(() => setState("error"));
  }, [initiallyOff]);

  async function undo() {
    setBusy(true);
    try {
      const result = await resubscribeAction();
      setState(result.ok ? "on" : "error");
    } catch {
      setState("error");
    } finally {
      setBusy(false);
    }
  }

  async function stopAgain() {
    setBusy(true);
    try {
      const result = await unsubscribeAction();
      setState(result.ok ? "off" : "error");
    } catch {
      setState("error");
    } finally {
      setBusy(false);
    }
  }

  if (state === "working") {
    return <p className="text-muted-foreground text-sm">Turning update DMs off…</p>;
  }

  if (state === "error") {
    return (
      <div className="space-y-3">
        <p className="text-sm">That didn&apos;t go through. Try again.</p>
        <button
          type="button"
          onClick={stopAgain}
          disabled={busy}
          className="border-input rounded-md border px-4 py-2 text-sm font-medium"
        >
          Stop update DMs
        </button>
      </div>
    );
  }

  if (state === "on") {
    return (
      <div className="space-y-3">
        <p className="text-sm">
          Update DMs are back on. You can stop them again whenever you like.
        </p>
        <button
          type="button"
          onClick={stopAgain}
          disabled={busy}
          className="border-input rounded-md border px-4 py-2 text-sm font-medium"
        >
          {busy ? "Stopping…" : "Stop update DMs"}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm">
        You&apos;re unsubscribed from Embassy update DMs. Project review results still arrive.
      </p>
      <button
        type="button"
        onClick={undo}
        disabled={busy}
        className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium"
      >
        {busy ? "Undoing…" : "Undo"}
      </button>
    </div>
  );
}
