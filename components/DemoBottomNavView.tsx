"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { DemoRenderProvider, type DemoRenderTarget } from "@/components/DemoRenderContext";
import { Finder } from "@/components/Finder";
import { PustakaView } from "@/components/PustakaView";
import { LiquidTabBar, type LiquidTabDefinition } from "@/components/LiquidTabBar";
import { DEFAULT_LOCALE } from "@/lib/i18n";
import { useLocale, useUi } from "@/components/LocaleProvider";
import { SectionOrnament } from "@/components/Ornament";
import { Faq } from "@/components/Faq";
import { JelajahView } from "@/components/JelajahView";

type NavId = "url" | "search" | "jelajah" | "history";

const NAV_IDS: NavId[] = ["url", "search", "jelajah", "history"];

interface IconProps {
  filled?: boolean;
}

const svgBase = {
  viewBox: "0 0 24 24",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

// Ikon Via URL & Cari Preset: sama persis dengan versi sebelumnya (dua warna,
// sama dengan tab di bagian atas). Dipakai permanen, bukan cuma saat aktif.
function LinkIcon() {
  return (
    <svg
      className="lgt-icon"
      viewBox="0 0 48 48"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g transform="scale(2)">
        <path
          d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"
          className="ic-fg"
          strokeWidth="1.9"
        />
        <path
          d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"
          className="ic-ac"
          strokeWidth="1.9"
        />
      </g>
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      className="lgt-icon"
      viewBox="0 0 48 48"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="20.5" cy="20.5" r="13.5" className="ic-fg" strokeWidth="3.3" />
      <path d="M30.1 30.1 43 43" className="ic-fg" strokeWidth="3.9" />
      <g transform="translate(20.5 20.5) scale(0.62) translate(-24 -24)">
        <g
          transform="translate(24 24) scale(0.8) translate(-24 -25.7)"
          className="ic-ac"
          strokeWidth="3.8"
        >
          <path d="M43.5,28.3294a19.5,19.5,0,0,0-39,0" />
          <path d="M18.4694,32.593a6.9229,6.9229,0,0,0,9.79-9.7905" />
          <path d="M23.25,39.1706a11.2273,11.2273,0,1,0,0-22.4545" />
          <path d="M34.6024,38.2223a14.6374,14.6374,0,1,0-20.7-20.7" />
        </g>
      </g>
    </svg>
  );
}

// Kompas: jarum di dalam lingkaran. Outline & filled satu gaya dengan ikon lain.
function JelajahIcon({ filled }: IconProps) {
  if (filled) {
    return (
      <svg {...svgBase} className="lgt-icon" fill="currentColor" stroke="none">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 2.6a9.4 9.4 0 1 0 0 18.8 9.4 9.4 0 0 0 0-18.8Zm4.9 4.5-2.8 6.6-6.6 2.8 2.8-6.6 6.6-2.8Z"
        />
        <path d="m12.6 11.4-3.1 1.3 1.3-3.1 3.1-1.3-1.3 3.1Z" fill="#0b0d12" />
      </svg>
    );
  }
  return (
    <svg {...svgBase} className="lgt-icon" fill="none" stroke="currentColor" strokeWidth={1.9}>
      <circle cx="12" cy="12" r="9.4" />
      <path d="m16.9 7.1-2.8 6.6-6.6 2.8 2.8-6.6 6.6-2.8Z" strokeLinejoin="round" />
      <path d="m12.6 11.4-3.1 1.3 1.3-3.1 3.1-1.3-1.3 3.1Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function HistoryIcon({ filled }: IconProps) {
  if (filled) {
    return (
      <svg {...svgBase} className="lgt-icon" fill="currentColor" stroke="none">
        <rect x="3.5" y="4" width="4" height="16" rx="1" />
        <rect x="9.5" y="4" width="4" height="16" rx="1" />
        <path d="M15.6 6.1l3.9-1 3.4 13.7-3.9 1z" />
      </svg>
    );
  }
  return (
    <svg {...svgBase} className="lgt-icon" fill="none" stroke="currentColor" strokeWidth={1.9}>
      <rect x="3.5" y="4" width="4" height="16" rx="1" />
      <rect x="9.5" y="4" width="4" height="16" rx="1" />
      <path d="M15.6 6.1l3.9-1 3.4 13.7-3.9 1z" strokeLinejoin="round" />
    </svg>
  );
}

const ICONS: Record<NavId, LiquidTabDefinition["Icon"]> = {
  url: LinkIcon,
  search: SearchIcon,
  jelajah: JelajahIcon,
  history: HistoryIcon,
};

const LABEL_KEYS: Record<NavId, "viaUrl" | "find" | "jelajah" | "history"> = {
  url: "viaUrl",
  search: "find",
  jelajah: "jelajah",
  history: "history",
};

const ROUTE_BY_TAB: Record<NavId, string> = {
  url: "/",
  search: "/search",
  jelajah: "/explore",
  history: "/history",
};

function tabFromPath(pathname: string): NavId {
  if (pathname === "/search") return "search";
  if (pathname === "/explore" || pathname === "/jelajah") return "jelajah";
  if (pathname === "/history") return "history";
  return "url";
}

export function DemoBottomNavView({
  enableWebRender,
  initialTab,
  initialQuery,
}: {
  enableWebRender: boolean;
  initialTab: NavId;
  initialQuery: string;
}) {
  const ui = useUi();
  const { locale } = useLocale();
  const router = useRouter();
  const [active, setActive] = useState<NavId>(initialTab);

  const switchTab = useCallback(
    (next: NavId) => {
      setActive(next);
      if (!enableWebRender && typeof window !== "undefined") {
        const target = ROUTE_BY_TAB[next];
        const nextUrl = locale === DEFAULT_LOCALE ? target : `${target}?lang=${encodeURIComponent(locale)}`;
        if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
          window.history.pushState(null, "", nextUrl);
        }
      }
    },
    [enableWebRender, locale],
  );

  useEffect(() => {
    if (enableWebRender || typeof window === "undefined") return;
    if (locale !== DEFAULT_LOCALE) {
      const sp = new URLSearchParams(window.location.search);
      if (!sp.get("lang")) {
        sp.set("lang", locale);
        window.history.replaceState(null, "", `${window.location.pathname}?${sp.toString()}${window.location.hash}`);
      }
    }
  }, [enableWebRender, locale]);

  useEffect(() => {
    if (enableWebRender) return;
    const onPop = () => {
      setActive(tabFromPath(window.location.pathname));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [enableWebRender]);

  const openWebRenderer = useCallback(
    (target: DemoRenderTarget) => {
      try {
        const w = window as unknown as { __amfAudioCtx?: AudioContext; webkitAudioContext?: typeof AudioContext };
        const AudioCtx = window.AudioContext || w.webkitAudioContext;
        if (AudioCtx) {
          if (!w.__amfAudioCtx || w.__amfAudioCtx.state === "closed") {
            w.__amfAudioCtx = new AudioCtx();
          }
          if (w.__amfAudioCtx.state === "suspended") {
            void w.__amfAudioCtx.resume().catch(() => {});
          }
        }
      } catch {
        // ignore
      }
      const qs = new URLSearchParams();
      qs.set("url", target.preset.url);
      qs.set("type", target.preset.type === "xml" ? "xml" : "5mb");
      if (target.creatorHandle) qs.set("creator", target.creatorHandle);
      if (target.fallbackAudioUrl) qs.set("audio", target.fallbackAudioUrl);
      router.push(`/demo-nav/render?${qs.toString()}`);
    },
    [router],
  );

  // Nama tab sama persis dengan menu am-finder (Via URL / Cari Preset / Pustaka).
  const tabs = useMemo<LiquidTabDefinition[]>(
    () =>
      NAV_IDS.map((id) => ({
        id,
        label: ui.menu.items[LABEL_KEYS[id]],
        Icon: ICONS[id],
      })),
    [ui],
  );

  return (
    <DemoRenderProvider value={enableWebRender ? { openWebRenderer } : null}>
    <div className="demo-nav-page">
      {active === "jelajah" ? (
        <JelajahView onExit={() => switchTab("search")} />
      ) : active === "history" ? (
        <PustakaView />
      ) : (
        <>
          <p className="page-tagline">{ui.home.tagline}</p>
          <h1 className="page-title">
            <span className="section-ornament" aria-hidden="true">
              <SectionOrnament />
            </span>
            {ui.home.title}
          </h1>
          <Finder
            key={active}
            hideTabs
            shortPlaceholder
            feedMode
            onSeeMoreExplore={() => switchTab("jelajah")}
            initialMode={active === "search" ? "search" : "url"}
            initialQuery={active === "search" ? initialQuery : ""}
            idleExtra={
              active === "url" ? (
                <Faq title={ui.states.faqTitle} items={ui.states.faq} />
              ) : null
            }
          />
        </>
      )}

      <LiquidTabBar
        tabs={tabs}
        active={NAV_IDS.indexOf(active)}
        onChange={(index) => switchTab(NAV_IDS[index])}
      />
    </div>
    </DemoRenderProvider>
  );
}
