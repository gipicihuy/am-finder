type FaqItem = {
  q: string;
  a: string;
  linkLabel: string;
  href: string;
};

export function Faq({ title, items }: { title: string; items: FaqItem[] }) {
  return (
    <section className="how faq" data-nosnippet>
      <h2 className="how-title">{title}</h2>
      <div className="faq-list">
        {items.map((item) => {
          const external = item.href.startsWith("http");
          return (
            <details className="faq-item" key={item.q}>
              <summary className="faq-q">
                <span>{item.q}</span>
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
                <p>{item.a}</p>
                {item.href ? (
                  <a
                    className="faq-link"
                    href={item.href}
                    {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  >
                    {item.linkLabel}
                  </a>
                ) : null}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
