"use client";

/**
 * The modal shell for every project popup: the box, its accessible name, the
 * receipt's reference strip, and the title row with the close button.
 *
 * "New project" is the reference receipt — cream paper with punched edges, a
 * dashed reference strip, and a full-width action. Submit and the reviewer's
 * note are the same kind of thing, so they use the same shell. They used to be
 * hand-copied blocks of JSX with a different (dark) class list, which is how
 * they drifted from the rest; sharing one component makes that impossible.
 *
 * The portal target stays with the caller.
 */
export default function TicketDialog({
  variant,
  title,
  reference,
  label,
  onClose,
  children,
}: {
  /**
   * project — the standard receipt: new project, submit, edit, reviewer's note
   * paper   — the build-log sheet, which draws its own close and no title
   */
  variant: "project" | "paper";
  /** Omitted for the paper sheet, which supplies its own header. */
  title?: React.ReactNode;
  /** Receipt strip above the title. Omit to leave it off. */
  reference?: string;
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const cls =
    variant === "paper"
      ? "gl-modal gl-modal--wide gl-modal--journal"
      : "gl-modal gl-modal--wide gl-modal--journal gl-modal--ticket";

  return (
    <div
      className={cls}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
    >
      {reference && (
        <div className="project-ticket-meta">
          <span className="project-ticket-reference">{reference}</span>
        </div>
      )}
      {title && (
        <div className="gl-head">
          <h2 className="gl-title">{title}</h2>
          <button type="button" onClick={onClose} className="gl-close" aria-label="Close">
            ×
          </button>
        </div>
      )}
      {children}
    </div>
  );
}
