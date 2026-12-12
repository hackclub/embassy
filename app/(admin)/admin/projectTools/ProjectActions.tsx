"use client";

import { useActionState } from "react";
import type { AdminFormState } from "@/app/actions/admin";
import { recheckDoubleDipAction } from "@/app/actions/admin-projects";
import {
  adminReassignOwnerAction,
  adminRemoveMemberAction,
  sendProjectAsTeamAction,
} from "@/app/actions/adminProjectTools";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import { Button } from "@/components/ui/button";

export type RosterMember = {
  userId: string;
  label: string;
  role: string;
};

type ActionState = AdminFormState;

function useToolAction(
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>,
) {
  return useActionState<ActionState, FormData>(action, undefined);
}

export function DoubleDipForm({ projectId }: { projectId: string }) {
  const [state, formAction, pending] = useToolAction(recheckDoubleDipAction);
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="id" value={projectId} />
      <Button type="submit" variant="outline" disabled={pending}>
        Recheck double dip
      </Button>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}

export function SendAsTeamForm({ projectId }: { projectId: string }) {
  const [state, formAction, pending] = useToolAction(sendProjectAsTeamAction);
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="projectId" value={projectId} />
      <Button type="submit" variant="outline" disabled={pending}>
        Send as one team
      </Button>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}

export function RosterForms({
  projectId,
  members,
}: {
  projectId: string;
  members: RosterMember[];
}) {
  const [removeState, removeAction, removing] = useToolAction(
    adminRemoveMemberAction,
  );
  const [reassignState, reassignAction, reassigning] = useToolAction(
    adminReassignOwnerAction,
  );
  const collaborators = members.filter((member) => member.role !== "OWNER");

  return (
    <div className="space-y-4">
      <ul className="divide-y" role="list">
        {members.map((member) => (
          <li
            key={member.userId}
            className="flex items-center justify-between gap-3 py-2 text-sm"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{member.label}</p>
              <p className="truncate font-mono text-xs text-muted-foreground">
                {member.userId}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {member.role === "OWNER" ? "Owner" : "Collaborator"}
              </span>
              {member.role !== "OWNER" && (
                <form action={removeAction}>
                  <input type="hidden" name="projectId" value={projectId} />
                  <input type="hidden" name="userId" value={member.userId} />
                  <Button
                    size="sm"
                    variant="outline"
                    type="submit"
                    disabled={removing}
                  >
                    Remove
                  </Button>
                </form>
              )}
            </div>
          </li>
        ))}
      </ul>

      {collaborators.length > 0 && (
        <form action={reassignAction} className="flex items-end gap-2">
          <div className="flex-1">
            <SelectField
              name="userId"
              aria-label="Reassign ownership to"
              defaultValue={collaborators[0]!.userId}
              options={collaborators.map((member) => ({
                value: member.userId,
                label: member.label,
              }))}
            />
          </div>
          <input type="hidden" name="projectId" value={projectId} />
          <Button
            type="submit"
            variant="outline"
            disabled={reassigning}
            className="shrink-0"
          >
            Reassign owner
          </Button>
        </form>
      )}

      <FormAlerts
        error={removeState?.error ?? reassignState?.error}
        ok={removeState?.ok ?? reassignState?.ok}
      />
    </div>
  );
}
