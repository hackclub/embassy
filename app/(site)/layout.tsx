import Header from "../components/Header";
import HeaderHeightProbe from "../components/HeaderHeightProbe";
import Footer from "../components/Footer";
import CornerLinks from "../components/CornerLinks";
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
      <SiteMain>{children}</SiteMain>
      <Footer />
      <CornerLinks />
      <PassportLogoIntro />
    </>
  );
}
