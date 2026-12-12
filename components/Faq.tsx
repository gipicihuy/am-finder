"use client";

import { Fragment, useState } from "react";

type FaqItem = {
  q: string;
  // Teks jawaban. Bagian yang diapit [kurung siku] menjadi tautan inline ke `href`.
  a: string;
  href: string;
};

function Answer({ text, href }: { text: string; href: string }) {
  if (!href) return <>{text}</>;
  const external = href.startsWith("http");
  const parts = text.split(/\[([^\]]+)\]/);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a
            key={i}
            className="faq-link"
            href={href}
            {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            {part}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export function Faq({ title, items }: { title: string; items: FaqItem[] }) {
  // Hanya satu pertanyaan terbuka: membuka yang lain menutup yang sebelumnya.
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <section className="how faq" data-nosnippet>
      <h2 className="how-title">{title}</h2>
      <div className="faq-list">
        {items.map((item, index) => (
          <details className="faq-item" key={item.q} open={openIndex === index}>
            <summary
              className="faq-q"
              onClick={(e) => {
                e.preventDefault();
                setOpenIndex(openIndex === index ? null : index);
              }}
            >
              <span className="faq-num">{index + 1}.</span>
              <span className="faq-q-text">{item.q}</span>
              <svg
                className="faq-chevron"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <div className="faq-a">
              <p>
                <Answer text={item.a} href={item.href} />
              </p>
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
