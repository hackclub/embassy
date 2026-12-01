import { slickPanelClass } from "../cardFinish";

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
    <section className={`${slickPanelClass} p-5 sm:p-6`}>
      <h2 className="font-polysans text-base font-medium">{title}</h2>
      {description ? (
        <p className="mt-1 text-sm text-govuk-text-muted">{description}</p>
      ) : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
