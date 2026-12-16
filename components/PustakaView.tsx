"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { HistoryRow, LibraryIcon } from "@/components/HistoryView";
import { useLocale, useUi } from "@/components/LocaleProvider";
import { SectionOrnament } from "@/components/Ornament";
import { TikTokLogo, YouTubeLogo } from "@/components/SupportedLinks";
import { format } from "@/lib/i18n";
import { HISTORY_UPDATED_EVENT, readHistoryEntries, type HistoryEntry } from "@/lib/history";
import { extractVideoUrl, presetPathOf, shortCodeOf, youtubeId } from "@/lib/tiktok-link";

// Halaman Pustaka sesuai mockups/pustaka.html: tab filter, urutan + cari,
// lalu daftar Koleksi. Datanya dari riwayat di perangkat (HISTORY_KEY).
// "Disimpan" = video yang belum dicek hasilnya (found === null), sama dengan
// label "Tersimpan" di riwayat lama.

type View = "all" | "found" | "missing" | "saved" | "tiktok" | "youtube";

const TAB_VIEWS: View[] = ["all", "found", "missing", "saved"];
const COLLECTION_VIEWS: View[] = ["saved", "found", "missing", "tiktok", "youtube"];

function sourceOf(entry: HistoryEntry): "tiktok" | "youtube" {
  if (entry.source) return entry.source;
  return youtubeId(entry.url) ? "youtube" : "tiktok";
}

function inView(entry: HistoryEntry, view: View): boolean {
  switch (view) {
    case "found":
      return entry.found === true;
    case "missing":
      return entry.found === false;
    case "saved":
      return entry.saved === true;
    case "tiktok":
      return sourceOf(entry) === "tiktok";
    case "youtube":
      return sourceOf(entry) === "youtube";
    default:
      return true;
  }
}

const svg = {
  viewBox: "0 0 24 24",
  width: 24,
  height: 24,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

const COLLECTION_ICONS: Record<string, ReactNode> = {
  saved: (
    <svg {...svg} fill="currentColor" stroke="none">
      <path d="M7 3.5h10A1.5 1.5 0 0 1 18.5 5v16.2l-6.5-4.6-6.5 4.6V5A1.5 1.5 0 0 1 7 3.5z" />
    </svg>
  ),
  found: (
    <svg {...svg}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l2.7 2.7L16 9.5" />
    </svg>
  ),
  missing: (
    <svg {...svg}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9l6 6M15 9l-6 6" />
    </svg>
  ),
  tiktok: <TikTokLogo className="pustaka-logo-tiktok" />,
  youtube: <YouTubeLogo className="pustaka-logo-youtube" />,
};

function thumbOf(entry: HistoryEntry): string | undefined {
  if (entry.thumb) return entry.thumb;
  const yt = entry.videoId && entry.source === "youtube" ? entry.videoId : youtubeId(entry.url);
  return yt ? `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` : undefined;
}

function CollageCell({ entry }: { entry?: HistoryEntry }) {
  const [failed, setFailed] = useState(false);
  const src = entry ? thumbOf(entry) : undefined;
  return src && !failed ? (
    <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  ) : (
    <span className="pustaka-collage-empty" aria-hidden="true" />
  );
}

function libraryDetail(entry: HistoryEntry): string | null {
  const url = extractVideoUrl(entry.url);
  if (!url) return null;
  const short = shortCodeOf(url);
  const path = (entry.detailPath && /^\/preset\/(?:tiktok|youtube)\/[\w-]+$/.test(entry.detailPath) ? entry.detailPath : null)
    ?? presetPathOf(url)
    ?? (short && /[a-z]/i.test(short) ? `/preset/tiktok/${short}` : "/preset");
  const params = new URLSearchParams({ url });
  if (entry.found !== true) params.set("scan", "manual");
  return `${path}?${params}`;
}

export function PustakaView() {
  const ui = useUi();
  const { locale } = useLocale();
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>("all");
  const [newestFirst, setNewestFirst] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [listAll, setListAll] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const snapshot = window.history.state?.amfLibrary;
    if (!snapshot) return;
    setView(snapshot.view);
    setNewestFirst(snapshot.newestFirst);
    setSearchOpen(snapshot.searchOpen);
    setQuery(snapshot.query);
    setListAll(snapshot.listAll);
  }, []);

  useEffect(() => {
    const snapshot = window.history.state?.amfLibrary;
    if (!loaded || !snapshot) return;
    const frame = requestAnimationFrame(() => window.scrollTo(0, snapshot.scrollY));
    return () => cancelAnimationFrame(frame);
  }, [loaded]);

  function rememberLibraryView() {
    window.history.replaceState({
      ...window.history.state,
      amfLibrary: { view, newestFirst, searchOpen, query, listAll, scrollY: window.scrollY },
    }, "");
  }


  // Waktu relatif ("5 menit yang lalu") diperbarui tiap 30 detik.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const sync = () => setEntries(readHistoryEntries());
    sync();
    setLoaded(true);
    window.addEventListener("storage", sync);
    window.addEventListener(HISTORY_UPDATED_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(HISTORY_UPDATED_EVENT, sync);
    };
  }, []);

  const counts = useMemo(() => {
    const out: Record<View, number> = { all: entries.length, found: 0, missing: 0, saved: 0, tiktok: 0, youtube: 0 };
    for (const entry of entries) {
      for (const key of COLLECTION_VIEWS) if (inView(entry, key)) out[key] += 1;
    }
    return out;
  }, [entries]);

  const q = query.trim().toLowerCase();
  const showList = view !== "all" || q.length > 0 || listAll;

  const list = useMemo(() => {
    const base = entries.filter((entry) => {
      if (!inView(entry, view)) return false;
      if (!q) return true;
      return [entry.title, entry.author, entry.url].some((value) => value?.toLowerCase().includes(q));
    });
    return newestFirst ? base : [...base].reverse();
  }, [entries, view, q, newestFirst]);

  const tabLabel: Record<string, string> = {
    all: ui.history.all,
    found: ui.history.foundTab,
    missing: ui.history.notFound,
    saved: ui.history.savedTab,
  };
  const collectionLabel: Record<string, string> = {
    saved: ui.history.savedTab,
    found: ui.history.foundTab,
    missing: ui.history.notFound,
    tiktok: ui.history.fromTikTok,
    youtube: ui.history.fromYouTube,
  };
  const inCollection = view === "tiktok" || view === "youtube";

  return (
    <section className="history-page pustaka" aria-labelledby="pustaka-title">
      <h1 className="page-title history-title" id="pustaka-title">
        <span className="section-ornament" aria-hidden="true">
          <SectionOrnament />
        </span>
        {ui.history.title}
      </h1>

      <div className="pustaka-tabs" role="tablist" aria-label={ui.history.filtersLabel}>
        {TAB_VIEWS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={view === value}
            className={`pustaka-tab${view === value ? " is-active" : ""}`}
            onClick={() => {
              setView(value);
              setListAll(false);
            }}
          >
            {tabLabel[value]}
          </button>
        ))}
      </div>

      <div className="pustaka-controls">
        <button
          type="button"
          className="pustaka-sort"
          onClick={() => setNewestFirst((current) => !current)}
          aria-label={newestFirst ? ui.history.newest : ui.history.oldest}
        >
          <span>{newestFirst ? ui.history.newest : ui.history.oldest}</span>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
          <svg
            className="pustaka-sort-dir"
            data-oldest={newestFirst ? undefined : "true"}
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M6 13l6 6 6-6" />
          </svg>
        </button>
        <button
          type="button"
          className="pustaka-search-btn"
          aria-label={ui.history.searchLabel}
          aria-expanded={searchOpen}
          onClick={() => {
            setSearchOpen((open) => !open);
            if (searchOpen) setQuery("");
          }}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M16.5 16.5 21 21" />
          </svg>
        </button>
      </div>

      {searchOpen ? (
        <input
          className="pustaka-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={ui.history.searchPlaceholder}
          aria-label={ui.history.searchLabel}
          autoFocus
        />
      ) : null}

      {loaded && !showList ? (
        <>
          <div className="pustaka-summary">
            <div className="pustaka-summary-top">
              <div className="pustaka-collage" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => (
                  <CollageCell key={entries[i]?.url ?? `empty-${i}`} entry={entries[i]} />
                ))}
              </div>
              <div className="pustaka-summary-text">
                <strong>{ui.history.yourVideos}</strong>
                <span>{format(ui.history.count, { count: counts.all })}</span>
              </div>
              <button
                type="button"
                className="pustaka-summary-go"
                aria-label={ui.history.openAll}
                disabled={entries.length === 0}
                onClick={() => setListAll(true)}
              >
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
            <div className="pustaka-summary-row">
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
                <path d="M11 18.5h2" />
              </svg>
              <span className="pustaka-summary-row-text">
                <strong>{ui.history.onDevice}</strong>
                <span>{ui.history.onDeviceSub}</span>
              </span>
            </div>
          </div>

          <h2 className="pustaka-section">{ui.history.collections}</h2>
          <div className="pustaka-collections">
            {COLLECTION_VIEWS.map((key) => (
              <button key={key} type="button" className="pustaka-coll" onClick={() => setView(key)}>
                <span className="pustaka-coll-icon">{COLLECTION_ICONS[key]}</span>
                <span className="pustaka-coll-name">{collectionLabel[key]}</span>
                <span className="pustaka-coll-count">{format(ui.history.count, { count: counts[key] })}</span>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 5l7 7-7 7" />
                </svg>
              </button>
            ))}
          </div>
        </>
      ) : null}

      {loaded && showList ? (
        <>
          {inCollection || (listAll && view === "all" && !q) ? (
            <button
              type="button"
              className="pustaka-back"
              onClick={() => {
                setView("all");
                setListAll(false);
              }}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
              {ui.history.backToCollections}
              {inCollection ? ` · ${collectionLabel[view]}` : ` · ${ui.history.all}`}
            </button>
          ) : null}
          {list.length === 0 ? (
            <div className="history-empty">
              <span className="history-empty-icon" aria-hidden="true">
                <LibraryIcon />
              </span>
              <strong>{ui.history.emptyTitle}</strong>
              <p>{ui.history.emptyList}</p>
            </div>
          ) : (
            <div className="history-list">
              <section className="history-group">
                {list.map((entry) => (
                  <HistoryRow key={entry.url} entry={entry} locale={locale} ui={ui} now={now} internalHref={libraryDetail(entry)} onNavigate={rememberLibraryView} />
                ))}
              </section>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
