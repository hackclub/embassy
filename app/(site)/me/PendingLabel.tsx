export default function PendingLabel({
  pending,
  label,
  children,
}: {
  pending: boolean;
  label?: string;
  children: React.ReactNode;
}) {
  const idle = children;
  const busy = label ?? "Saving…";
  // Both labels stay pinned to the same grid cell. Leaving the hidden one
  // auto-placed gave it a second column, so the visible text sat left of
  // centre in every button that swaps its label.
  return (
    <span aria-hidden={pending} className="grid place-items-center">
      <span
        className={`col-start-1 row-start-1 ${pending ? "invisible" : ""}`}
      >
        {idle}
      </span>
      <span
        aria-hidden="true"
        className={`col-start-1 row-start-1 ${pending ? "" : "invisible"}`}
      >
        {busy}
      </span>
    </span>
  );
}
