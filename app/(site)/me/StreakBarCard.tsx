"use client";

import { useEffect, useMemo, useState } from "react";
import { BellIcon, BellOffIcon } from "lucide-react";
import { streakDayView } from "@/lib/streak-progress";

type StreakPollTick = {
  doneSeconds: number;
  journaledToday: boolean;
  hasClaims: boolean;
};

type StreakBarInitial = StreakPollTick & {
  remindersEnabled: boolean;
  remindersAvailable: boolean;
  nowMs: number;
};

const pollIntervalMs = 30_000;
const pollTimeoutMs = 15_000;
const retryBaseMs = 10_000;
const retryMaxMs = 120_000;
const staleAfterFailures = 2;

export default function StreakBarCard({
  initial,
}: {
  initial: StreakBarInitial;
}) {
  const [tick, setTick] = useState<StreakPollTick>({
    doneSeconds: initial.doneSeconds,
    journaledToday: initial.journaledToday,
    hasClaims: initial.hasClaims,
  });
  const [remindersEnabled, setRemindersEnabled] = useState(
    initial.remindersEnabled,
  );
  const [saving, setSaving] = useState(false);
  const [nowMs, setNowMs] = useState(initial.nowMs);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let request: AbortController | null = null;

    const schedule = (delayMs: number) => {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void refresh();
      }, delayMs);
    };

    const refresh = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), pollTimeoutMs);
      try {
        const response = await fetch("/api/me/streak", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`streak poll: ${response.status}`);
        const body = (await response.json()) as StreakPollTick;
        if (!Number.isFinite(body.doneSeconds)) {
          throw new Error("streak poll: no seconds");
        }
        if (stopped) return;
        failures = 0;
        setStale(false);
        setTick({
          doneSeconds: body.doneSeconds,
          journaledToday: Boolean(body.journaledToday),
          hasClaims: Boolean(body.hasClaims),
        });
        schedule(pollIntervalMs);
      } catch {
        failures += 1;
        if (!stopped && failures >= staleAfterFailures) setStale(true);
        schedule(Math.min(retryBaseMs * 2 ** (failures - 1), retryMaxMs));
      } finally {
        clearTimeout(timeout);
        request = null;
        inFlight = false;
      }
    };

    const wake = () => {
      if (stopped) return;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      void refresh();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") wake();
    };

    void refresh();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", wake);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", wake);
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

  const view = useMemo(
    () => streakDayView(tick.doneSeconds, new Date(nowMs)),
    [tick.doneSeconds, nowMs],
  );

  return (
    <aside
      aria-label="Daily streak progress"
      className="w-64 rounded-xl border border-govuk-grey-2/80 bg-govuk-grey-1/95 px-4 py-3 shadow-sm backdrop-blur-sm sm:w-72"
    >
      <div className="mb-2 flex items-center justify-between gap-3 font-inconsolata text-xs text-govuk-black/70">
        <span>{view.dateLabel}</span>
        <div className="flex items-center gap-2">
          <span>
            {view.timeLeftLabel}{" "}
            <span className="text-govuk-black/45">left today</span>
          </span>
          <button
            type="button"
            aria-label={
              remindersEnabled
                ? "Turn off slack reminders"
                : "Turn on slack reminders"
            }
            title={
              initial.remindersAvailable
                ? undefined
                : "link a slack account to get nudges"
            }
            disabled={saving || !initial.remindersAvailable}
            onClick={() => void toggleReminders()}
            className="p-1 text-govuk-black/45 transition-colors hover:text-govuk-black/70 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {remindersEnabled ? (
              <BellIcon
                strokeWidth={2.5}
                className="h-3.5 w-3.5 text-govuk-blue"
              />
            ) : (
              <BellOffIcon strokeWidth={2.5} className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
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
      {!tick.hasClaims && (
        <p className="mt-1.5 text-right font-inconsolata text-[10px] text-govuk-red">
          add your hackatime projects to a project so your time counts
        </p>
      )}
      {tick.hasClaims && !tick.journaledToday && (
        <p className="mt-1.5 text-right font-inconsolata text-[10px] text-govuk-black/45">
          journal today to keep the streak
        </p>
      )}
      {stale && (
        <p
          role="status"
          className="mt-1 text-right font-inconsolata text-[10px] text-govuk-red"
        >
          not refreshing, retrying
        </p>
      )}
    </aside>
  );
}
