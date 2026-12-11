export default function SlideFrame({
  children,
  className = ""
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`wrapped-column relative z-10 flex h-full flex-col justify-center gap-4 overflow-hidden px-6 pb-24 pt-24 ${className}`}
    >
      {children}
    </div>
  );
}
