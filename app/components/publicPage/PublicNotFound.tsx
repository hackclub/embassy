import { slickPanelClass } from "@/app/(site)/me/cardFinish";
import ApplyTheme from "./ApplyTheme";
import PublicShell from "./PublicShell";

export default function PublicNotFound() {
  return (
    <PublicShell>
      <ApplyTheme />
      <section className={`${slickPanelClass} p-6 sm:p-10`}>
        <h1 className="font-pixel-hackers text-3xl sm:text-4xl">Nothing here</h1>
        <p className="mt-3 text-sm text-govuk-text-muted">
          This link doesn&apos;t work. Check it was copied in full, or ask whoever sent it
          for a new one.
        </p>
      </section>
    </PublicShell>
  );
}
