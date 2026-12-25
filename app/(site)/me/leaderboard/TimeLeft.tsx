"use client";

import { useEffect, useState } from "react";
import { secondsUntilUtcMidnight } from "@/lib/streak-progress";
import { timeLeftText } from "./boardText";

export default function TimeLeft({ seconds }: { seconds: number }) {
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    const tick = () => setLeft(secondsUntilUtcMidnight(new Date()));
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, []);

  return <span className="tabular-nums">{timeLeftText(left)} left today</span>;
}
