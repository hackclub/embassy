export default function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-4 font-inconsolata text-xs uppercase tracking-[0.08em] text-govuk-text-muted">
      {children}
    </p>
  );
}
