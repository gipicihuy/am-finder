"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PresetFeed, type FeedItem } from "@/components/PresetFeed";
import { CandSkeleton } from "@/components/CandSkeleton";
import { SectionOrnament } from "@/components/Ornament";
import { useUi } from "@/components/LocaleProvider";
import { format } from "@/lib/i18n";
import { getSecurityToken, withSecurityToken } from "@/lib/anti-scrape-client";

type JelajahItem = FeedItem & { videoId: string; expired?: boolean };

type JelajahResponse = {
  ok: boolean;
  items?: JelajahItem[];
  nextCursor?: string | null;
  total?: number;
  error?: string;
};

const PAGE_SIZE = 12;

function GridThumb({ thumb, fallback }: { thumb?: string; fallback?: string }) {
  const [src, setSrc] = useState(thumb || fallback);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setSrc(thumb || fallback);
    setFailed(false);
  }, [thumb, fallback]);
  if (!src || failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (fallback && src !== fallback) setSrc(fallback);
        else setFailed(true);
      }}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
    />
  );
}

function GridAvatar({ src, handle }: { src?: string; handle: string }) {
  const [failed, setFailed] = useState(false);
  const initial = handle.replace(/^@/, "").charAt(0).toUpperCase() || "?";
  return (
    <span className="cand-avatar" aria-hidden="true">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        initial
      )}
    </span>
  );
}

/**
 * Tab Jelajah di /demo-nav: feed vertikal tak berujung berisi video preset
 * terverifikasi. Halaman diambil dari /api/jelajah dengan seed acak per sesi,
 * lalu PresetFeed yang memutar (maksimal 3 <video> di DOM).
 */
export function JelajahView() {
  const ui = useUi();
  const seedRef = useRef(0);
  if (seedRef.current === 0) {
    seedRef.current = (Math.floor(Math.random() * 0x7fffffff) | 0) || 1;
  }
  const cursorRef = useRef<string | null>(null);
  const loadingRef = useRef(false);
  const exhaustedRef = useRef(false);
  const seenRef = useRef<Set<string>>(new Set());
  const refreshingRef = useRef<Set<string>>(new Set());
  const refreshChainRef = useRef<Promise<void>>(Promise.resolve());

  const [items, setItems] = useState<JelajahItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [firstLoaded, setFirstLoaded] = useState(false);
  const [feedStart, setFeedStart] = useState<number | null>(null);
  const tileRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const sentinelRef = useRef<HTMLDivElement>(null);

  /**
   * Satu per satu: URL CDN yang kedaluwarsa diminta ulang ke server (yang
   * menghormati kuota tikwm). Tidak pernah dipicu scroll - hanya saat halaman
   * baru masuk.
   */
  const scheduleRefresh = useCallback((fresh: JelajahItem[]) => {
    for (const it of fresh) {
      if (!it.expired || !it.videoId || refreshingRef.current.has(it.videoId)) continue;
      refreshingRef.current.add(it.videoId);
      refreshChainRef.current = refreshChainRef.current.then(async () => {
        try {
          const token = await getSecurityToken();
          const res = await fetch(withSecurityToken(`/api/jelajah/refresh?id=${it.videoId}`, token));
          const json = (await res.json()) as { ok: boolean; playUrl?: string };
          if (json.ok && json.playUrl) {
            setItems((prev) =>
              prev.map((x) =>
                x.videoId === it.videoId ? { ...x, playUrl: json.playUrl, expired: false } : x,
              ),
            );
          }
        } catch {
          /* biarkan poster tampil; dicoba lagi saat halaman berikutnya dimuat */
        } finally {
          refreshingRef.current.delete(it.videoId);
        }
      });
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingRef.current || exhaustedRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError("");
    try {
      const token = await getSecurityToken();
      const params = new URLSearchParams({ seed: String(seedRef.current), limit: String(PAGE_SIZE) });
      if (cursorRef.current) params.set("cursor", cursorRef.current);
      const res = await fetch(withSecurityToken(`/api/jelajah?${params.toString()}`, token), {
        headers: { accept: "application/json" },
      });
      const json = (await res.json()) as JelajahResponse;
      if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
      cursorRef.current = json.nextCursor ?? null;
      if (!json.nextCursor) exhaustedRef.current = true;
      const fresh: JelajahItem[] = [];
      for (const it of json.items ?? []) {
        if (seenRef.current.has(it.videoId)) continue;
        seenRef.current.add(it.videoId);
        fresh.push(it);
      }
      if (fresh.length) {
        setItems((prev) => [...prev, ...fresh]);
        scheduleRefresh(fresh);
      }
      setFirstLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [scheduleRefresh]);

  useEffect(() => {
    void loadMore();
  }, [loadMore]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !firstLoaded) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore();
      },
      { rootMargin: "700px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [firstLoaded, items.length, loadMore]);

  const heading = (
    <div className="section-head explore-head">
      <div className="explore-title-wrap">
        <h2 className="section-title">
          <span className="section-ornament" aria-hidden="true">
            <SectionOrnament />
          </span>
          {ui.search.exploreTitle}
        </h2>
      </div>
    </div>
  );

  if (!firstLoaded && loading) {
    return (
      <section className="jelajah-grid" role="status" aria-label={ui.search.jelajahLoading}>
        {heading}
        <div className="cand-deck is-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <CandSkeleton key={i} />
          ))}
        </div>
      </section>
    );
  }

  if (!firstLoaded && error) {
    return (
      <div className="jelajah-state jelajah-state-error">
        <p>{ui.search.jelajahError}</p>
        <button
          type="button"
          className="jelajah-retry"
          onClick={() => {
            exhaustedRef.current = false;
            void loadMore();
          }}
        >
          {ui.search.jelajahRetry}
        </button>
      </div>
    );
  }

  if (firstLoaded && items.length === 0) {
    return (
      <div className="jelajah-state jelajah-state-error">
        <p>{ui.search.jelajahEmpty}</p>
      </div>
    );
  }

  return (
    <>
      <section className="jelajah-grid" aria-label={ui.search.exploreTitle}>
        {heading}
        <div className="cand-deck is-grid">
          {items.map((item, index) => (
            <button
              key={item.videoId}
              ref={(el) => {
                tileRefs.current[index] = el;
              }}
              type="button"
              className="cand-tile"
              aria-label={format(ui.search.checkFrom, { name: item.handle || ui.search.thisVideo })}
              onClick={() => setFeedStart(index)}
            >
              <span className="cand-thumb is-grid">
                <GridThumb thumb={item.thumb} fallback={item.thumbFallback} />
              </span>
              <span className="cand-body">
                <span className="cand-name">
                  <GridAvatar src={item.avatar} handle={item.handle || ""} />
                  <span className="cand-handle">{item.handle || ui.search.videoFallback}</span>
                </span>
                <span className="cand-desc">{item.snippet || ui.search.noCaption}</span>
                {item.presetCount ? (
                  <span className="cand-preset-chip">
                    {item.presetType ? (
                      <span className={`cand-preset-type is-${item.presetType}`}>{item.presetType.toUpperCase()}</span>
                    ) : null}
                    <span className="cand-preset-count">
                      {item.presetCount > 1
                        ? format(ui.search.explorePresetsCount, { count: item.presetCount })
                        : ui.search.explorePresetSingle}
                    </span>
                  </span>
                ) : null}
              </span>
            </button>
          ))}
          {loading
            ? Array.from({ length: 4 }, (_, i) => <CandSkeleton key={`sk-${i}`} />)
            : null}
        </div>
        <div ref={sentinelRef} className="jelajah-sentinel" aria-hidden="true" />
      </section>
      {feedStart !== null ? (
        <PresetFeed
          items={items}
          startIndex={feedStart}
          onClose={(last) => {
            setFeedStart(null);
            requestAnimationFrame(() => tileRefs.current[last]?.scrollIntoView({ block: "center" }));
          }}
          onNeedMore={() => void loadMore()}
          loadingMore={loading}
        />
      ) : null}
    </>
  );
}
