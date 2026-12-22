import PixelSilhouettes from "./PixelSilhouettes";

export default function MeBackdrop({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`relative isolate min-h-screen overflow-hidden bg-white dark:bg-[#0b0c0c] ${className ?? ""}`}
    >
      <PixelSilhouettes />
      <div className="relative z-10 mx-auto max-w-7xl">{children}</div>
    </section>
  );
}
