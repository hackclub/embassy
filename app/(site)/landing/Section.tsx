import type { ReactNode } from "react";

export default function Section({
  id,
  tone,
  eyebrow,
  title,
  titleId,
  h2ClassName = "",
  children,
}: {
  id?: string;
  tone: "navy" | "paper" | "yellow";
  eyebrow: string;
  title: ReactNode;
  titleId?: string;
  h2ClassName?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`rw-section rw-section--${tone}`} aria-labelledby={titleId}>
      <div className="rw-container">
        <span className="rw-eyebrow">{eyebrow}</span>
        <h2 id={titleId} className={`rw-h2 ${h2ClassName}`.trim()}>
          {title}
        </h2>
        {children}
      </div>
    </section>
  );
}
