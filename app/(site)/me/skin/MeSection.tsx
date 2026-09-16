import MeTabs from "../MeTabs";

export default function MeSection({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div id="pix-dark" data-header-dark className="bg-pix-void text-pix-ink">
      <div className="mx-auto max-w-6xl px-4 pt-[92px] pb-24 sm:px-6 md:pt-[104px]">
        <MeTabs />
        {children}
      </div>
    </div>
  );
}
