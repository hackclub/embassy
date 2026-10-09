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
      <span className={pending ? "invisible" : "col-start-1 row-start-1"}>{idle}</span>
      <span aria-hidden="true" className={pending ? "col-start-1 row-start-1" : "invisible"}>
        {busy}
      </span>
    </span>
  );
}
