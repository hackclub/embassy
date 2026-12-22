export default function MeHeader({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-pixel-hackers noselect text-4xl leading-[0.9] text-govuk-black sm:text-5xl lg:text-6xl">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-3 text-sm text-govuk-text-muted">{subtitle}</p>
        )}
      </div>
      {children}
    </header>
  );
}
