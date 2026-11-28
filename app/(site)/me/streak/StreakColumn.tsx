"use client";

import { useEffect, useRef, useState } from "react";
import { MetalFinish, asideMetal, cardClass, streakMetal } from "../cardFinish";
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
      <p className={`${styles.title} text-4xl leading-none`}>
        {count ?? "…"}
        <span className={styles.unit}>{count === 1 ? " day" : " days"}</span>
      </p>
      <p className={`${styles.subtitle} mt-2 text-sm leading-none`}>
        keep your streak going
      </p>
    </>
  );
}

export default function StreakColumn({ stats }: { stats: StreakStats | null }) {
  const [open, setOpen] = useState(false);
  const [topHeight, setTopHeight] = useState<number | null>(null);
  const compactRef = useRef<HTMLDivElement>(null);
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
        <MetalFinish layers={streakMetal} />
        <StreakTitle count={count} />
      </div>
      <div className={`${cardClass} ${styles.below}`}>
        <MetalFinish layers={asideMetal} />
        <ShipSummary stats={stats} />
      </div>

      {stats && (
        <div
          role="button"
          tabIndex={0}
          aria-expanded={open}
          className={`${cardClass} ${styles.panel} cursor-pointer text-left`}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setOpen((wasOpen) => !wasOpen);
            }
            if (event.key === "Escape") setOpen(false);
          }}
        >
          <MetalFinish layers={streakMetal} />
          <div className={styles.head}>
            <StreakTitle count={count} />
          </div>
          <div className={styles.body}>
            <ol aria-label="last seven days" className={styles.tray}>
              {stats.week.map((day, cellIndex) => (
                <li
                  key={day.dayKey}
                  title={`${dayLabel.format(new Date(`${day.dayKey}T00:00:00Z`))}: ${stateLabel[day.state]}`}
                  className={`${styles.cell} ${day.state === "missed" ? "" : styles[day.state]}`}
                  style={{ "--cellIndex": cellIndex } as React.CSSProperties}
                />
              ))}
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
