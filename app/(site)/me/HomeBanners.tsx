import Link from "next/link";
import type { HomeBannerToneValue } from "@/lib/services/homePage.service";

export type HomeBannerView = {
  id: string;
  title: string;
  body: string | null;
  tone: HomeBannerToneValue;
  linkUrl: string | null;
  linkLabel: string | null;
};

const toneClasses: Record<HomeBannerToneValue, string> = {
  INFO: "border-l-4 border-govuk-blue bg-govuk-grey-1",
  SUCCESS: "govuk-notification-banner--success",
  WARNING: "govuk-notification-banner--warning",
  ERROR: "govuk-notification-banner--error",
};

const linkClasses =
  "mt-2 inline-block text-sm font-bold text-govuk-blue underline underline-offset-2 hover:text-govuk-blue-hover";

function BannerLink({ href, label }: { href: string; label: string }) {
  if (href.startsWith("/")) {
    return (
      <Link href={href} className={linkClasses}>
        {label}
      </Link>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={linkClasses}
    >
      {label}
    </a>
  );
}

export default function HomeBanners({ banners }: { banners: HomeBannerView[] }) {
  if (banners.length === 0) return null;

  return (
    <section aria-label="Announcements" className="mb-8">
      {banners.map((banner) => (
        <div
          key={banner.id}
          className={`govuk-notification-banner ${toneClasses[banner.tone]}`}
          role={banner.tone === "ERROR" ? "alert" : "status"}
        >
          <p className="text-base font-bold text-govuk-black">{banner.title}</p>
          {banner.body && (
            <p className="mt-1 whitespace-pre-wrap text-sm text-govuk-black">
              {banner.body}
            </p>
          )}
          {banner.linkUrl && (
            <BannerLink
              href={banner.linkUrl}
              label={banner.linkLabel ?? "Read more"}
            />
          )}
        </div>
      ))}
    </section>
  );
}
