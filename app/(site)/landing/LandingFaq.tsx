"use client";

import { useState, type ReactNode } from "react";

export type LandingFaqItem = { question: string; answer: ReactNode };

export default function LandingFaq({ items }: { items: LandingFaqItem[] }) {
  const [open, setOpen] = useState<Set<number>>(new Set());

  const toggle = (i: number) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  // even column split, numbering continues 01..N across both columns
  const firstColumn = Math.ceil(items.length / 2);
  const columns = [
    { faqs: items.slice(0, firstColumn), start: 0 },
    { faqs: items.slice(firstColumn), start: firstColumn },
  ].filter((column) => column.faqs.length > 0);

  return (
    <div className="embassy-faqs">
      {columns.map((column, columnIndex) => (
        <div className="embassy-faqs__col" key={columnIndex}>
          {column.faqs.map((faq, itemIndex) => {
            const num = column.start + itemIndex;
            const isOpen = open.has(num);
            return (
              <div
                className={`embassy-faq${isOpen ? " is-open" : ""}`}
                key={faq.question}
              >
                <button
                  type="button"
                  className="embassy-faq__trigger"
                  aria-expanded={isOpen}
                  aria-controls={`embassy-faq-panel-${num}`}
                  id={`embassy-faq-trigger-${num}`}
                  onClick={() => toggle(num)}
                >
                  <span className="embassy-faq__num">
                    {String(num + 1).padStart(2, "0")}
                  </span>
                  <span className="embassy-faq__q">{faq.question}</span>
                  <b className="embassy-faq__plus" aria-hidden="true">
                    +
                  </b>
                </button>
                <div
                  id={`embassy-faq-panel-${num}`}
                  role="region"
                  aria-labelledby={`embassy-faq-trigger-${num}`}
                  className="embassy-faq__panel"
                >
                  <div className="embassy-faq__inner">
                    <p>{faq.answer}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
