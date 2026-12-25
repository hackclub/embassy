"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cardClass } from "../cardFinish";
import PixelFinish from "../home/PixelFinish";
import styles from "./streakColumn.module.css";
import type { StreakStats } from "./streakStats";

const dayLabel = new Intl.DateTimeFormat("en", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const stateLabel = {
  met: "streak kept",
  frozen: "frozen",
  today: "today, not done yet",
  missed: "missed",
} as const;

function ShipSummary({ stats }: { stats: StreakStats | null }) {
  const tiles = [
    { label: "hours", value: stats ? `${stats.ships.hours}h` : "…" },
    { label: "projects", value: stats?.ships.projects ?? "…" },
    { label: "approved", value: stats?.ships.approved ?? "…" },
    { label: "stamps", value: stats?.ships.stamps ?? "…" },
  ];
  return (
    <div className={styles.ships}>
      <p className={`${styles.subtitle} text-sm leading-none`}>shipped so far</p>
      <dl className={styles.shipGrid}>
        {tiles.map((tile) => (
          <div key={tile.label} className={styles.shipTile}>
            <dt className="text-xs leading-none opacity-70">{tile.label}</dt>
            <dd className="mt-1.5 text-2xl leading-none tabular-nums">
              {tile.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function StreakTitle({ count }: { count: number | null }) {
  return (
    <>
      <span className={`${styles.title} block text-4xl leading-none`}>
        {count ?? "…"}
        <span className={styles.unit}>{count === 1 ? " day" : " days"}</span>
      </span>
      <span className={`${styles.subtitle} mt-2 block text-sm leading-none`}>
        keep your streak going
      </span>
    </>
  );
}

export default function StreakColumn({ stats }: { stats: StreakStats | null }) {
  const [open, setOpen] = useState(false);
  const [topHeight, setTopHeight] = useState<number | null>(null);
  const compactRef = useRef<HTMLDivElement>(null);
  const bodyId = useId();
  const count = stats?.current ?? null;

  useEffect(() => {
    const compact = compactRef.current;
    if (!compact) return;
    const observer = new ResizeObserver(() =>
      setTopHeight(compact.getBoundingClientRect().height),
    );
    observer.observe(compact);
    return () => observer.disconnect();
  }, []);

  const statLines = stats
    ? [
        `${stats.freezes} ${stats.freezes === 1 ? "freeze" : "freezes"}`,
        `${stats.longest} max streak`,
        `${stats.shipped} shipped`,
        `${stats.loggedHours}h logged`,
      ]
    : [];

  return (
    <div
      className={styles.column}
      data-open={open && stats ? "" : undefined}
      data-ready={topHeight !== null && stats ? "" : undefined}
      data-loading={stats ? undefined : ""}
      onPointerLeave={() => setOpen(false)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      style={{ "--topHeight": `${topHeight ?? 0}px` } as React.CSSProperties}
    >
      <div
        ref={compactRef}
        className={`${cardClass} ${styles.compact} ${styles.head}`}
        onPointerEnter={() => setOpen(true)}
      >
        <PixelFinish field="ripples" />
        <StreakTitle count={count} />
      </div>
      <div className={`${cardClass} ${styles.below}`}>
        <PixelFinish field="diamonds" />
        <ShipSummary stats={stats} />
      </div>

      {stats && (
        <div
          className={`${cardClass} ${styles.panel} text-left`}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
        >
          {/* the numbers move down once the height is known, so paint again around them */}
          <PixelFinish key={topHeight} field="ripples" />
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            className={`${styles.head} w-full cursor-pointer`}
            onClick={() => setOpen(true)}
          >
            <StreakTitle count={count} />
          </button>
          <div id={bodyId} className={styles.body}>
            <ol aria-label="last seven days" className={styles.tray}>
              {stats.week.map((day, cellIndex) => {
                const dateText = dayLabel.format(
                  new Date(`${day.dayKey}T00:00:00Z`),
                );
                const dayText = `${dateText}: ${stateLabel[day.state]}`;
                return (
                  <li
                    key={day.dayKey}
                    title={dayText}
                    className={`${styles.cell} ${day.state === "missed" ? "" : styles[day.state]}`}
                    style={{ "--cellIndex": cellIndex } as React.CSSProperties}
                  >
                    <span className="sr-only">{dayText}</span>
                  </li>
                );
              })}
            </ol>
            <ul className={styles.stats}>
              {statLines.map((line, statIndex) => (
                <li
                  key={line}
                  className={styles.stat}
                  style={{ "--statIndex": statIndex } as React.CSSProperties}
                >
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
