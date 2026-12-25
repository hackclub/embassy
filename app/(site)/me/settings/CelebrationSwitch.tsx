"use client";

import { useState } from "react";
import SwitchControl from "./SwitchControl";

export default function CelebrationSwitch({
  initialEnabled,
}: {
  initialEnabled: boolean;
}) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function toggle() {
    const next = !enabled;
    setEnabled(next);
    setSaving(true);
    setFailed(false);
    try {
      const response = await fetch("/api/me/celebrations", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      if (!response.ok || response.redirected) {
        throw new Error("request failed");
      }
    } catch {
      setEnabled(!next);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {failed ? (
        <span role="alert" className="text-sm text-[#a12622] dark:text-red-400">
          Could not save
        </span>
      ) : null}
      <SwitchControl
        checked={enabled}
        label="Celebrate my ships and streaks in Slack"
        disabled={saving}
        onClick={toggle}
      />
    </div>
  );
}
