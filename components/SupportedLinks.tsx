export function SupportedLinks({ title }: { title: string }) {
  return (
    <section className="how supported" data-nosnippet>
      <h2 className="how-title">{title}</h2>
      <div className="supported-chips">
        <span className="supported-chip">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" />
            <path d="M14 3c.4 2.6 2 4.2 5 4.5" />
          </svg>
          TikTok
        </span>
        <span className="supported-chip">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="6" width="18" height="12" rx="4" />
            <path d="m10.5 9.5 4 2.5-4 2.5z" />
          </svg>
          YouTube
        </span>
      </div>
      <p className="supported-ex">vt.tiktok.com/xxx · tiktok.com/@user/video/xxx · youtu.be/xxx</p>
    </section>
  );
}
