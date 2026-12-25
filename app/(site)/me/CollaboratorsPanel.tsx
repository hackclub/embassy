"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  generateInviteAction,
  removeMemberAction,
  leaveProjectAction,
} from "@/app/actions/project-members";

export type PanelMember = {
  id: string;
  userId: string;
  role: string;
  displayName: string;
};

export default function CollaboratorsPanel({
  projectId,
  members,
  viewerIsOwner,
  readOnly = false,
  className = "",
}: {
  projectId: string;
  members: PanelMember[];
  viewerIsOwner: boolean;
  readOnly?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [code, setCode] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function invite() {
    setError(null);
    const result = await generateInviteAction(projectId);
    if (result.error) setError(result.error);
    else if (result.code && result.link) {
      setCode(result.code);
      setLink(result.link);
      router.refresh();
    }
  }

  async function remove(userId: string) {
    setError(null);
    const form = new FormData();
    form.set("projectId", projectId);
    form.set("memberUserId", userId);
    const result = await removeMemberAction(form);
    if (result.error) setError(result.error);
    else router.refresh();
  }

  async function leave() {
    setError(null);
    const form = new FormData();
    form.set("projectId", projectId);
    const result = await leaveProjectAction(form);
    if (result.error) setError(result.error);
    else router.replace("/me/projects");
  }

  async function copyLink() {
    if (!code) return;
    try {
      const origin = window.location.origin;
      await navigator.clipboard.writeText(`${origin}${link}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Couldn't copy the link. Copy the code below instead.");
    }
  }

  return (
    <section className={className} aria-label="Team">
      <h3 className="gl-label">Team</h3>
      <ul className="mt-2 flex flex-col gap-1">
        {members.length === 0 ? (
          <li className="gl-empty">No members yet.</li>
        ) : (
          members.map((member) => (
            <li
              key={member.id}
              className="flex items-center justify-between gap-2 border-b border-govuk-grey-4 pb-1 last:border-0"
            >
              <span className="font-inconsolata text-sm text-govuk-black">
                {member.displayName}
                {member.role === "OWNER" && (
                  <span className="ml-1 text-govuk-grey-4">(owner)</span>
                )}
              </span>
              {viewerIsOwner && member.role !== "OWNER" && (
                <button
                  type="button"
                  onClick={() => remove(member.userId)}
                  className="font-inconsolata text-xs font-bold uppercase text-govuk-red underline underline-offset-2 hover:opacity-80"
                >
                  Remove
                </button>
              )}
            </li>
          ))
        )}
      </ul>

      {readOnly ? null : viewerIsOwner ? (
        <div className="mt-4 flex flex-col items-start gap-2">
          {link ? (
            <div className="w-full rounded-lg border border-govuk-grey-2 bg-govuk-grey-1 p-3">
              <p className="font-inconsolata text-xs text-govuk-grey-4">
                Share this invite link
              </p>
              <p className="break-all font-inconsolata text-sm text-govuk-black">
                {typeof window !== "undefined"
                  ? window.location.origin + link
                  : link}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={copyLink}
                  className="gl-btn-quiet"
                >
                  {copied ? "Copied" : "Copy link"}
                </button>
                <button type="button" onClick={invite} className="gl-btn-quiet">
                  New invite
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={invite} className="gl-btn-fill">
              Invite a collaborator
            </button>
          )}
          {error ? (
            <p role="alert" className="text-sm font-bold text-govuk-red">
              {error}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mt-4">
          <button type="button" onClick={leave} className="gl-btn-quiet">
            Leave project
          </button>
          {error ? (
            <p role="alert" className="mt-1 text-sm font-bold text-govuk-red">
              {error}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
