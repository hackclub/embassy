export default function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div>
        <p className="text-sm font-medium">{title}</p>
        {description ? (
          <p className="text-sm text-[var(--muted-ink)]">{description}</p>
        ) : null}
      </div>
      {children}
    </div>
  );
}
