import theme from "@/app/embassyTheme.module.css";

export default function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`${theme.panel} p-4 sm:p-6`}>
      <h2 className={`${theme.heading} text-xl`}>{title}</h2>
      {description ? (
        <p className="mt-1 text-sm text-[var(--muted-ink)]">{description}</p>
      ) : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
