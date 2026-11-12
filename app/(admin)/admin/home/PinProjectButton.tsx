"use client";

import { useActionState } from "react";
import { PinIcon, PinOffIcon } from "lucide-react";
import { setProjectPinnedAction } from "@/app/actions/homePage";
import type { HomePageFormState } from "@/app/actions/homePage";
import { Button } from "@/components/ui/button";

export default function PinProjectButton({
  projectId,
  isPinned,
}: {
  projectId: string;
  isPinned: boolean;
}) {
  const [state, action, pending] = useActionState<HomePageFormState, FormData>(
    setProjectPinnedAction,
    undefined,
  );

  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="pinned" value={isPinned ? "false" : "true"} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {isPinned ? (
          <PinOffIcon aria-hidden="true" />
        ) : (
          <PinIcon aria-hidden="true" />
        )}
        {isPinned ? "Unpin from home" : "Pin to home"}
      </Button>
      <p role="status" className="text-xs text-muted-foreground">
        {state?.ok}
      </p>
      {state?.error && (
        <p role="alert" className="text-xs text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
