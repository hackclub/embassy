import Header from "../components/Header";
import HeaderHeightProbe from "../components/HeaderHeightProbe";
import Footer from "../components/Footer";
import SiteHeaderGate from "../components/SiteHeaderGate";
import SiteMain from "../components/SiteMain";
import PassportLogoIntro from "../components/PassportLogoIntro";
import "./landing/rework.css";

export default function SiteLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      <a
        href="#main-content"
        className="govuk-skip-link bg-govuk-black px-4 py-2 text-sm font-bold text-govuk-white no-underline focus:static focus:w-auto focus:overflow-visible"
      >
        Skip to main content
      </a>
      <SiteHeaderGate>
        <Header />
        <HeaderHeightProbe />
      </SiteHeaderGate>
      {/* The ported site2026 header is fixed/transparent, so the page needs
          clearance for it. SiteMain applies it from --site-header-h, which
          HeaderHeightProbe measures off the live header — change the header's
          padding or logo and the clearance follows, instead of three
          hand-copied numbers going stale. */}
      <SiteMain>{children}</SiteMain>
      <Footer />
      {/* Site-wide, so a refresh plays the same intro everywhere and the header
          logo is the only resting mark. The landing page used to mount its own
          copy, which put a second logo in the same corner. */}
      <PassportLogoIntro />
    </>
  );
}
