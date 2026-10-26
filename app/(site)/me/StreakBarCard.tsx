"use client";

import { useEffect, useState } from "react";
import { streakDayView } from "@/lib/streak-progress";

type StreakPollTick = {
  doneSeconds: number;
  journaledToday: boolean;
};

type StreakBarInitial = StreakPollTick & {
  remindersEnabled: boolean;
  remindersAvailable: boolean;
};

const POLL_INTERVAL_MS = 30_000;

export default function StreakBarCard({
  initial,
}: {
  initial: StreakBarInitial;
}) {
  const [tick, setTick] = useState<StreakPollTick>(initial);
  const [remindersEnabled, setRemindersEnabled] = useState(
    initial.remindersEnabled,
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const response = await fetch("/api/me/streak", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as StreakPollTick;
        if (!cancelled && Number.isFinite(body.doneSeconds)) {
          setTick({
            doneSeconds: body.doneSeconds,
            journaledToday: Boolean(body.journaledToday),
          });
        }
      } catch {}
    };
    const timer = setInterval(refresh, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const toggleReminders = async () => {
    const next = !remindersEnabled;
    setSaving(true);
    try {
      const response = await fetch("/api/me/streak/reminders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      const body = (await response.json()) as { enabled?: boolean };
      if (response.ok && typeof body.enabled === "boolean") {
        setRemindersEnabled(body.enabled);
      }
    } catch {
    } finally {
      setSaving(false);
    }
  };

  const view = streakDayView(tick.doneSeconds, new Date());

  return (
    <aside
      aria-label="Daily streak progress"
      className="w-64 rounded-xl border border-govuk-grey-2/80 bg-govuk-grey-1/95 px-4 py-3 shadow-sm backdrop-blur-sm sm:w-72"
    >
      <div className="mb-2 flex items-baseline justify-between gap-3 font-inconsolata text-xs text-govuk-black/70">
        <span>{view.dateLabel}</span>
        <span>
          {view.timeLeftLabel}{" "}
          <span className="text-govuk-black/45">left today</span>
        </span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={view.pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 overflow-hidden rounded-full bg-govuk-black/10"
      >
        <div
          className="h-full rounded-full bg-govuk-blue"
          style={{ width: `${view.pct}%` }}
        />
      </div>
      <div className="mt-2 flex items-baseline justify-end gap-1.5">
        <span className="font-inconsolata text-sm font-bold tabular-nums text-govuk-black">
          {view.doneLabel}
        </span>
        <span className="font-inconsolata text-xs text-govuk-black/45">
          of 1h
        </span>
      </div>
      {!tick.journaledToday && (
        <p className="mt-1.5 text-right font-inconsolata text-[10px] text-govuk-black/45">
          journal today to keep the streak
        </p>
      )}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-govuk-black/10 pt-2">
        {initial.remindersAvailable ? (
          <button
            type="button"
            role="switch"
            aria-checked={remindersEnabled}
            disabled={saving}
            onClick={() => void toggleReminders()}
            className="flex items-center gap-2 font-inconsolata text-[10px] text-govuk-black/45 hover:text-govuk-black/70 disabled:opacity-50"
          >
            <span
              className={`relative inline-flex h-3.5 w-6 shrink-0 rounded-full transition-colors ${
                remindersEnabled ? "bg-govuk-blue" : "bg-govuk-black/20"
              }`}
            >
              <span
                className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all ${
                  remindersEnabled ? "left-3" : "left-0.5"
                }`}
              />
            </span>
            remind me to finish my hour
          </button>
        ) : (
          <span className="font-inconsolata text-[10px] text-govuk-black/45">
            link a slack account to get nudges
          </span>
        )}
      </div>
      {remindersEnabled && (
        <p className="mt-1.5 text-right font-inconsolata text-[10px] text-govuk-black/45">
          an evening slack nudge if you miss the hour
        </p>
      )}
    </aside>
  );
}
