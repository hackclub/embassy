"use client";

import { useActionState } from "react";
import Link from "next/link";
import {
  adminReassignOwnerAction,
  adminRemoveMemberAction,
} from "@/app/actions/admin-projects";
import type { AdminFormState } from "@/app/actions/admin";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type RosterMember = {
  userId: string;
  displayName: string | null;
  name: string | null;
  email: string | null;
  role: string;
};

export default function TeamCard({
  projectId,
  members,
}: {
  projectId: string;
  members: RosterMember[];
}) {
  const [removeState, removeAction, removing] = useActionState<
    AdminFormState,
    FormData
  >(adminRemoveMemberAction, undefined);
  const [reassignState, reassignAction, reassigning] = useActionState<
    AdminFormState,
    FormData
  >(adminReassignOwnerAction, undefined);

  const owner = members.find((m) => m.role === "OWNER");
  const collaborators = members.filter((m) => m.role !== "OWNER");

  if (members.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Team ({members.length})</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y" role="list">
          {members.map((m) => (
            <li
              key={m.userId}
              className="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {m.displayName ?? m.name ?? m.email ?? "Unnamed member"}
                </p>
                {m.email && (
                  <p className="text-muted-foreground text-xs truncate">
                    {m.email}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {m.role === "OWNER" ? "Owner" : "Collaborator"}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  render={<Link href={`/admin/users/${m.userId}`} />}
                >
                  Open
                </Button>
                {m.role !== "OWNER" && owner && (
                  <form action={removeAction}>
                    <input type="hidden" name="projectId" value={projectId} />
                    <input type="hidden" name="userId" value={m.userId} />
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
          <form action={reassignAction} className="mt-4 flex items-end gap-2">
            <div className="flex-1">
              <SelectField
                name="userId"
                aria-label="Reassign ownership to"
                defaultValue={collaborators[0]!.userId}
                options={collaborators.map((m) => ({
                  value: m.userId,
                  label: m.displayName ?? m.name ?? m.email ?? m.userId,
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
              Reassign
            </Button>
          </form>
        )}

        <div className="mt-3">
          <FormAlerts
            error={removeState?.error ?? reassignState?.error}
            ok={removeState?.ok ?? reassignState?.ok}
          />
        </div>
      </CardContent>
    </Card>
  );
}
