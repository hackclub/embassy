"use client";

import { useMemo } from "react";
import type { ProjectDraft } from "./projectDraft";

/** owner/repo from a git URL, for the ticket's repo line. */
function parseRepo(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const parts = u.pathname.replace(/\.git$/, "").split("/").filter(Boolean);
    if (parts.length >= 2) return `${parts[0]}/${parts[1]}`;
    return u.hostname || null;
  } catch {
    return null;
  }
}

function Barcode({ seed }: { seed: string }) {
  const bars = useMemo(() => {
    let h = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    const next = () => (h = (Math.imul(h, 1664525) + 1013904223) >>> 0);
    const out: Array<{ bar: boolean; modules: number }> = [];
    const RUNS = 21;
    for (let i = 0; i < RUNS; i++) {
      const guard = i === 0 || i === RUNS - 1;
      out.push({ bar: true, modules: guard ? 3 : 1 + (next() % 4) });
      out.push({ bar: false, modules: 1 });
    }
    return out;
  }, [seed]);
  return (
    <div className="boarding-barcode" aria-hidden="true">
      {bars.map((b, i) => (
        <span
          key={i}
          className={b.bar ? "boarding-bar" : "boarding-gap"}
          style={{ width: `${b.modules * 2}px` }}
        />
      ))}
    </div>
  );
}

/**
 * The tearable stub, shown but inert: a preview of what gets cut at ship time,
 * not something you drag here. Same paper and seam as the real stub, with the
 * cut instructions left out - a preview has nothing to teach the maker.
 */
function PreviewStub() {
  return (
    <div className="boarding-stub" data-locked="true">
      <div className="boarding-seam" aria-hidden="true" />
      <div className="boarding-stub-paper boarding-stub-action" aria-hidden="true">
        <span className="boarding-label">Embassy</span>
      </div>
    </div>
  );
}

/**
 * Live preview of the boarding pass a new project will become. Read-only;
 * mirrors the visual language of the real card (same boarding-pass classes)
 * so the maker sees exactly what ships — including the stub that gets cut at
 * ship time, shown inert. No open-build-log button: that only makes sense for
 * a saved project.
 */
export default function ProjectCardPreview({ draft }: { draft: ProjectDraft }) {
  const title = draft.title?.trim() || "Untitled project";
  const description = draft.description?.trim() || "No description yet.";
  const repo = parseRepo(draft.githubUrl);
  const hackatime = draft.hackatimeProjects ?? [];
  const hasThumb = Boolean(draft.thumbnailUrl);

  return (
    <div className="boarding-pass boarding-pass--preview" aria-live="polite" aria-label="Project preview">
      <div className="boarding-main">
        {hasThumb && draft.thumbnailUrl ? (
          <div className="boarding-preview-thumb">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={draft.thumbnailUrl} alt="" />
          </div>
        ) : null}
        <div className="boarding-content">
          <h3 className="boarding-title">{title}</h3>
          <p className="boarding-description">{description}</p>
          {repo && <p className="boarding-repo">{repo}</p>}
          {hackatime.length > 0 && (
            <ul className="boarding-preview-chips" role="list">
              {hackatime.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="boarding-links">
          <span className="boarding-label">Open build log</span>
          {draft.demoUrl && <span>Demo</span>}
        </div>
        <Barcode seed={`${title}${draft.githubUrl ?? ""}`} />
      </div>
      <PreviewStub />
    </div>
  );
}
