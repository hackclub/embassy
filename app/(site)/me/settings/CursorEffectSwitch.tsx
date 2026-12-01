"use client";

import {
  setCursorEffectEnabled,
  useCursorEffectEnabled,
} from "@/lib/pixel/cursorEffectPreference";
import SwitchControl from "./SwitchControl";

export default function CursorEffectSwitch() {
  const enabled = useCursorEffectEnabled();

  return (
    <SwitchControl
      checked={enabled}
      label="Cursor effect"
      onClick={() => setCursorEffectEnabled(!enabled)}
    />
  );
}
