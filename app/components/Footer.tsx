import Link from "next/link";
import FooterDither from "./FooterDither";
import MadeWith from "./MadeWith";

const MORE_FROM_US: { label: string; href: string; external?: boolean }[] = [
  { label: "Your dashboard", href: "/me" },
  {
    label: "Hackatime",
    href: "https://hackatime.hackclub.com",
    external: true,
  },
  { label: "For organizers", href: "mailto:passports@hackclub.com" },
];

function FooterLink({
  href,
  external,
  children,
}: {
  href: string;
  external?: boolean;
  children: React.ReactNode;
}) {
  const cls =
    "pointer-events-auto underline underline-offset-4 transition-colors hover:text-pix-yellow focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pix-yellow font-semibold";
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
        {children}
      </a>
    );
  }
  if (href.startsWith("mailto:")) {
    return (
      <a href={href} className={cls}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}

export default function Footer() {
  return (
    <footer
      data-header-dark
      className="relative isolate flex min-h-[55vh] flex-col overflow-hidden bg-[#006B3F] text-[#fffbf1]"
    >
      <FooterDither />
      <div className="pointer-events-none relative z-10 mt-auto flex flex-col-reverse flex-wrap items-start justify-between gap-8 px-6 pb-8 pt-20 md:flex-row md:items-end md:px-12">
        <div className="font-inconsolata text-pix-ink">
          <p className="text-sm font-semibold uppercase leading-[2] tracking-wide opacity-90">
            <MadeWith />
            <br />
            <FooterLink href="https://hackclub.com/donate" external>
              Donate [501(c)(3) nonprofit]
            </FooterLink>
            <br />
            <FooterLink href="mailto:passports@hackclub.com">
              Contact us
            </FooterLink>
            <br />
            <span className="opacity-90">
              * POC of Embassy is @barnav —{" "}
            </span>
            <FooterLink href="mailto:barnav@hackclub.com">
              barnav@hackclub.com
            </FooterLink>
          </p>
        </div>
        <div className="text-right font-inconsolata">
          <p className="text-[0.7rem] font-bold uppercase tracking-[0.22em] text-[#fffbf1]/70">
            more from us
          </p>
          <p className="mt-4 text-base font-semibold uppercase leading-[2.2]">
            {MORE_FROM_US.map((link, i) => (
              <span key={link.label}>
                {i > 0 && <br />}
                <FooterLink href={link.href} external={link.external}>
                  {link.label}
                </FooterLink>
              </span>
            ))}
          </p>
        </div>
      </div>
    </footer>
  );
}
