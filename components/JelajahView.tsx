"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PresetFeed, type FeedItem } from "@/components/PresetFeed";
import { useUi } from "@/components/LocaleProvider";
import { getSecurityToken, withSecurityToken } from "@/lib/anti-scrape-client";

type JelajahItem = FeedItem & { videoId: string; expired?: boolean };

type JelajahResponse = {
  ok: boolean;
  items?: JelajahItem[];
  nextCursor?: string | null;
  total?: number;
  error?: string;
};

const PAGE_SIZE = 8;

/**
 * Tab Jelajah di /demo-nav: feed vertikal tak berujung berisi video preset
 * terverifikasi. Halaman diambil dari /api/jelajah dengan seed acak per sesi,
 * lalu PresetFeed yang memutar (maksimal 3 <video> di DOM).
 */
export function JelajahView({ onExit }: { onExit: () => void }) {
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

  // Skeleton saat halaman pertama dimuat.
  if (!firstLoaded && loading) {
    return (
      <div className="jelajah-state" role="status" aria-label={ui.search.jelajahLoading}>
        <div className="jelajah-skeleton" aria-hidden="true">
          <span className="jelajah-skeleton-bar" />
          <span className="jelajah-skeleton-meta" />
          <span className="jelajah-skeleton-meta short" />
        </div>
        <div className="jelajah-skeleton" aria-hidden="true">
          <span className="jelajah-skeleton-bar" />
          <span className="jelajah-skeleton-meta" />
          <span className="jelajah-skeleton-meta short" />
        </div>
      </div>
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
    <PresetFeed
      items={items}
      startIndex={0}
      onClose={() => onExit()}
      onNeedMore={() => void loadMore()}
      loadingMore={loading}
    />
  );
}
