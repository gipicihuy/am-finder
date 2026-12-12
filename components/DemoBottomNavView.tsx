"use client";

import { useMemo, useState } from "react";
import { Finder } from "@/components/Finder";
import { HistoryView } from "@/components/HistoryView";
import { LiquidTabBar, type LiquidTabDefinition } from "@/components/LiquidTabBar";
import { useUi } from "@/components/LocaleProvider";
import { SectionOrnament } from "@/components/Ornament";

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

// Ikon sama dengan tab "Via URL", "Pencarian", "Histori" di am-finder,
// tapi satu warna (currentColor) supaya cocok dengan lens liquid glass.
function LinkIcon({ filled }: IconProps) {
  return (
    <svg {...svgBase} className="lgt-icon" fill="none" stroke="currentColor" strokeWidth={filled ? 2.6 : 1.9}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function SearchIcon({ filled }: IconProps) {
  return (
    <svg {...svgBase} className="lgt-icon" fill="none" stroke="currentColor" strokeWidth={filled ? 2.6 : 1.9}>
      <circle cx="10.6" cy="10.6" r="6.8" />
      <path d="M15.7 15.7 21 21" />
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
          <Finder key={active} initialMode={active === "search" ? "search" : "url"} />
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
