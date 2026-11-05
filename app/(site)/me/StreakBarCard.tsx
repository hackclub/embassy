"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { BellIcon, BellOffIcon } from "lucide-react";
import { streakDayView } from "@/lib/streak-progress";
import "./streakCard.css";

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

const noopSubscribe = () => () => {};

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
  const [nudgeNote, setNudgeNote] = useState<string | null>(null);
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
    if (!initial.remindersAvailable) {
      setNudgeNote("link a slack account to get nudges");
      return;
    }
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
        setNudgeNote(
          body.enabled
            ? "reminders on, our slack bot will nudge you if you haven't hit your hour"
            : "reminders off",
        );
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

  const goalMet = view.pct >= 100;
  const mounted = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const reminderLabel = remindersEnabled
    ? "Turn off slack reminders"
    : "Remind me on slack to finish my streak";

  if (!mounted) return null;

  return createPortal(
    <div className="streak-card-anchor">
      <aside aria-label="Daily streak progress" className="streak-card">
        <div className="streak-card__row">
          <span>Daily streak · {view.dateLabel}</span>
          <span className="streak-card__right">
            {view.timeLeftLabel} left
            <button
              type="button"
              aria-label={reminderLabel}
              title={reminderLabel}
              data-on={remindersEnabled}
              disabled={saving}
              onClick={() => void toggleReminders()}
              className="streak-card__bell"
            >
              {remindersEnabled ? (
                <BellIcon strokeWidth={2.5} className="h-3.5 w-3.5" />
              ) : (
                <BellOffIcon strokeWidth={2.5} className="h-3.5 w-3.5" />
              )}
            </button>
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Time logged today"
          aria-valuenow={view.pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={`${view.doneLabel} of 1h`}
          className="streak-card__track"
        >
          <div
            className="streak-card__fill"
            data-edge={view.pct > 0 && view.pct < 100}
            style={{ width: `${view.pct}%` }}
          />
        </div>
        <div className="streak-card__row">
          <span>
            <strong className="streak-card__done">{view.doneLabel}</strong> of 1
            hour
          </span>
          <span>{goalMet ? "Goal met" : `${view.remainingLabel} to go`}</span>
        </div>
        {!tick.hasClaims && (
          <p className="streak-card__note" data-tone="alert">
            add your hackatime projects to a project so your time counts
          </p>
        )}
        {tick.hasClaims && !tick.journaledToday && (
          <p className="streak-card__note">journal today to keep the streak</p>
        )}
        {nudgeNote && (
          <p role="status" className="streak-card__note">
            {nudgeNote}
          </p>
        )}
        {stale && (
          <p role="status" className="streak-card__note" data-tone="alert">
            not refreshing, retrying
          </p>
        )}
      </aside>
    </div>,
    document.body,
  );
}
