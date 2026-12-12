"use client";

import { useMemo, useState } from "react";
import { Finder } from "@/components/Finder";
import { HistoryView } from "@/components/HistoryView";
import { LiquidTabBar, type LiquidTabDefinition } from "@/components/LiquidTabBar";
import { useUi } from "@/components/LocaleProvider";
import { SectionOrnament } from "@/components/Ornament";
import { SupportedLinks } from "@/components/SupportedLinks";
import { Faq } from "@/components/Faq";

type NavId = "url" | "search" | "history";

const NAV_IDS: NavId[] = ["url", "search", "history"];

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

function HistoryIcon({ filled }: IconProps) {
  if (filled) {
    return (
      <svg {...svgBase} className="lgt-icon" fill="currentColor" stroke="none">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-1 3h2v5.3l3.35 1.95-1 1.72L11 12.45V6Z"
        />
      </svg>
    );
  }
  return (
    <svg {...svgBase} className="lgt-icon" fill="none" stroke="currentColor" strokeWidth={1.9}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

const ICONS: Record<NavId, LiquidTabDefinition["Icon"]> = {
  url: LinkIcon,
  search: SearchIcon,
  history: HistoryIcon,
};

const LABEL_KEYS: Record<NavId, "viaUrl" | "find" | "history"> = {
  url: "viaUrl",
  search: "find",
  history: "history",
};

export function DemoBottomNavView() {
  const ui = useUi();
  const [active, setActive] = useState<NavId>("url");

  // Nama tab sama persis dengan menu am-finder (Via URL / Cari Preset / Histori).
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
    <div className="demo-nav-page">
      {active === "history" ? (
        <HistoryView />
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
            initialMode={active === "search" ? "search" : "url"}
            idleExtra={
              active === "url" ? (
                <>
                  <SupportedLinks title={ui.states.supportedTitle} />
                  <Faq title={ui.states.faqTitle} items={ui.states.faq} />
                </>
              ) : null
            }
          />
        </>
      )}

      <LiquidTabBar
        tabs={tabs}
        active={NAV_IDS.indexOf(active)}
        onChange={(index) => setActive(NAV_IDS[index])}
      />
    </div>
  );
}
