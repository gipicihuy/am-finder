"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PresetFeed, type FeedItem } from "@/components/PresetFeed";
import { FeedSkeleton } from "@/components/FeedSkeleton";
import { useUi } from "@/components/LocaleProvider";
import { getSecurityToken, withSecurityToken } from "@/lib/anti-scrape-client";
import { extractTikTokId } from "@/lib/video-util";

type JelajahItem = FeedItem & { videoId: string; expired?: boolean };

type JelajahResponse = {
  ok: boolean;
  items?: JelajahItem[];
  nextCursor?: string | null;
  total?: number;
  error?: string;
};

type JelajahItemResponse = {
  ok: boolean;
  reason?: string;
  item?: JelajahItem;
  error?: string;
};

const PAGE_SIZE = 12;

/**
 * Tab Jelajah: feed vertikal tak berujung berisi video preset terverifikasi.
 * Mendukung deep link /explore/<videoId> dengan lookup cache O(1) paralel
 * bersama halaman rekomendasi awal, dedup berdasarkan videoId, dan update
 * address bar via history.replaceState tanpa memicu navigasi Next.js.
 */
export function JelajahView({
  onExit,
  initialVideoId,
  syncUrl,
}: {
  onExit: () => void;
  initialVideoId: string;
  syncUrl: boolean;
}) {
  const ui = useUi();
  const seedRef = useRef(0);
  if (seedRef.current === 0) {
    seedRef.current = (Math.floor(Math.random() * 0x7fffffff) | 0) || 1;
  }
  const targetIdRef = useRef<string>(initialVideoId.trim());
  const lastSyncedIdRef = useRef<string>("");
  const cursorRef = useRef<string | null>(null);
  const loadingRef = useRef(false);
  const exhaustedRef = useRef(false);
  const seenRef = useRef<Set<string>>(new Set());
  const refreshingRef = useRef<Set<string>>(new Set());
  const refreshChainRef = useRef<Promise<void>>(Promise.resolve());

  const [items, setItems] = useState<JelajahItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deepLinkError, setDeepLinkError] = useState<"" | "invalid" | "not_found" | "unavailable">("");
  const [firstLoaded, setFirstLoaded] = useState(false);

  const refreshOne = useCallback((vid: string, isTarget = false) => {
    if (!vid || refreshingRef.current.has(vid)) return;
    refreshingRef.current.add(vid);
    refreshChainRef.current = refreshChainRef.current.then(async () => {
      try {
        const token = await getSecurityToken();
        const res = await fetch(withSecurityToken(`/api/jelajah/refresh?id=${vid}`, token));
        const json = (await res.json()) as { ok: boolean; playUrl?: string };
        if (json.ok && json.playUrl) {
          setItems((prev) =>
            prev.map((x) =>
              x.videoId === vid ? { ...x, playUrl: json.playUrl, expired: false } : x,
            ),
          );
          return;
        }
        if (isTarget) setDeepLinkError("unavailable");
      } catch {
        if (isTarget) setDeepLinkError("unavailable");
      } finally {
        refreshingRef.current.delete(vid);
      }
    });
  }, []);

  /**
   * Satu per satu: URL CDN yang kedaluwarsa diminta ulang ke server (yang
   * menghormati kuota tikwm). Tidak pernah dipicu scroll - hanya saat halaman
   * baru masuk atau saat item gagal diputar.
   */
  const scheduleRefresh = useCallback(
    (fresh: JelajahItem[]) => {
      for (const it of fresh) {
        if (!it.expired || !it.videoId) continue;
        refreshOne(it.videoId, false);
      }
    },
    [refreshOne],
  );

  const loadMore = useCallback(async (markLoaded = true) => {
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
      if (markLoaded) setFirstLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [scheduleRefresh]);

  const loadDeepLinkTarget = useCallback(
    async (targetId: string) => {
      if (!/^\d{15,20}$/.test(targetId)) {
        setDeepLinkError("invalid");
        setLoading(false);
        setFirstLoaded(true);
        return;
      }

      // Jalankan lookup target dan halaman rekomendasi awal secara paralel,
      // namun tahan render PresetFeed sampai target berada di indeks 0.
      const recsPromise = loadMore(false);
      try {
        const token = await getSecurityToken();
        const res = await fetch(withSecurityToken(`/api/jelajah/item?id=${targetId}`, token), {
          headers: { accept: "application/json" },
        });
        const json = (await res.json()) as JelajahItemResponse;
        if (!res.ok || !json.ok || !json.item) {
          setDeepLinkError(res.status === 400 ? "invalid" : "not_found");
          setFirstLoaded(true);
          return;
        }
        const target = json.item;
        seenRef.current.add(target.videoId);
        setItems((prev) => [target, ...prev.filter((x) => x.videoId !== target.videoId)]);
        setFirstLoaded(true);
        if (target.expired) {
          refreshOne(target.videoId, true);
        }
      } catch {
        setDeepLinkError("not_found");
        setFirstLoaded(true);
      }
      await recsPromise;
    },
    [loadMore, refreshOne],
  );

  useEffect(() => {
    const targetId = targetIdRef.current;
    if (targetId) {
      void loadDeepLinkTarget(targetId);
    } else {
      void loadMore();
    }
  }, [loadDeepLinkTarget, loadMore]);

  const continueToExplore = useCallback(() => {
    targetIdRef.current = "";
    lastSyncedIdRef.current = "";
    setDeepLinkError("");
    if (syncUrl && typeof window !== "undefined") {
      window.history.replaceState(window.history.state, "", "/explore");
    }
    if (items.length === 0 && !loadingRef.current) {
      exhaustedRef.current = false;
      void loadMore();
    }
  }, [items.length, loadMore, syncUrl]);

  const handleActiveItemChange = useCallback(
    (item: FeedItem) => {
      if (!syncUrl || typeof window === "undefined") return;
      const vid = item.videoId || extractTikTokId(item.url);
      if (!vid || vid === lastSyncedIdRef.current) return;
      lastSyncedIdRef.current = vid;
      const nextPath = `/explore/${vid}`;
      if (window.location.pathname !== nextPath) {
        window.history.replaceState(window.history.state, "", nextPath);
      }
    },
    [syncUrl],
  );

  const handleVideoFail = useCallback(
    (item: FeedItem) => {
      const vid = item.videoId || extractTikTokId(item.url);
      if (!vid) return;
      const isTarget = Boolean(targetIdRef.current && targetIdRef.current === vid);
      refreshOne(vid, isTarget);
    },
    [refreshOne],
  );

  if (!firstLoaded && !error && !deepLinkError) {
    return <FeedSkeleton label={ui.search.jelajahLoading} backLabel={ui.search.backLabel} onBack={onExit} />;
  }

  if (deepLinkError) {
    const msg =
      deepLinkError === "invalid"
        ? ui.search.jelajahInvalidId
        : deepLinkError === "unavailable"
          ? ui.search.jelajahVideoUnavailable
          : ui.search.jelajahNotFound;
    return (
      <div className="jelajah-state jelajah-state-error">
        <p>{msg}</p>
        <button type="button" className="jelajah-retry" onClick={continueToExplore}>
          {ui.search.jelajahContinue}
        </button>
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
      onActiveItemChange={handleActiveItemChange}
      onVideoFail={handleVideoFail}
    />
  );
}
