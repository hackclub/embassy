"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

export const shortDate: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
};

export const shortDateTime: Intl.DateTimeFormatOptions = {
  ...shortDate,
  hour: "2-digit",
  minute: "2-digit",
};

export const numericDateTime: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
};

export default function LocalDate({
  value,
  options,
}: {
  value: string | Date;
  options?: Intl.DateTimeFormatOptions;
}) {
  // the server does not know the viewer's time zone, so hydrate in UTC first
  const hydrated = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return new Intl.DateTimeFormat("en-GB", {
    ...options,
    timeZone: hydrated ? undefined : "UTC",
  }).format(new Date(value));
}
