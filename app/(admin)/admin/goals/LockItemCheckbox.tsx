export default function LockItemCheckbox({
  defaultChecked,
}: {
  defaultChecked: boolean;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        name="locksItem"
        defaultChecked={defaultChecked}
        className="mt-0.5 size-4"
      />
      Lock the item: nobody can buy it from the start day until the goal is
      reached
    </label>
  );
}
