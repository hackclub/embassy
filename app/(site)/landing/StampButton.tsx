export default function StampButton({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a href={href} className="start-now start-now--green embassy-stamp-btn">
      <span className="embassy-stamp-btn__label">{children}</span>
    </a>
  );
}
