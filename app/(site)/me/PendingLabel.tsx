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
