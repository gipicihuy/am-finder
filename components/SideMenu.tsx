"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AmLogo } from "@/components/AmLogo";
import { APK_URL } from "@/lib/app-links";
import { isInAndroidApp, isIos } from "@/lib/in-app";
import { clearBrandFlight, flyBrand, prefersReducedMotion } from "@/lib/brand-flight";
import { useLocale, useUi } from "@/components/LocaleProvider";
import { ThemeToggle } from "@/components/ThemeToggle";
import { detectApkVersion } from "@/lib/apk-version";
import type { Locale } from "@/lib/i18n";

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isUrlPath(pathname: string): boolean {
  return pathname === "/" || pathname.startsWith("/preset");
}

function isSearchPath(pathname: string): boolean {
  return pathname === "/search";
}

function isHistoryPath(pathname: string): boolean {
  return pathname === "/history" || pathname.startsWith("/history/");
}

function MenuIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 256 256" aria-hidden="true" focusable="false">
      <g fill="currentColor">
        <rect x="32" y="60" width="192" height="24" rx="12" />
        <rect x="32" y="116" width="192" height="24" rx="12" />
        <rect x="32" y="172" width="192" height="24" rx="12" />
      </g>
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg className="drawer-icon-fill" viewBox="-3 -3 38 38" aria-hidden="true" focusable="false">
      <path d="M26.576 5.363c-2.69-2.69-6.406-4.354-10.511-4.354-8.209 0-14.865 6.655-14.865 14.865 0 2.732 0.737 5.291 2.022 7.491l-0.038-0.070-2.109 7.702 7.879-2.067c2.051 1.139 4.498 1.809 7.102 1.809h0.006c8.209-0.003 14.862-6.659 14.862-14.868 0-4.103-1.662-7.817-4.349-10.507l0 0zM16.062 28.228h-0.005c-0 0-0.001 0-0.001 0-2.319 0-4.489-0.64-6.342-1.753l0.056 0.031-0.451-0.267-4.675 1.227 1.247-4.559-0.294-0.467c-1.185-1.862-1.889-4.131-1.889-6.565 0-6.822 5.531-12.353 12.353-12.353s12.353 5.531 12.353 12.353c0 6.822-5.53 12.353-12.353 12.353h-0zM22.838 18.977c-0.371-0.186-2.197-1.083-2.537-1.208-0.341-0.124-0.589-0.185-0.837 0.187-0.246 0.371-0.958 1.207-1.175 1.455-0.216 0.249-0.434 0.279-0.805 0.094-1.15-0.466-2.138-1.087-2.997-1.852l0.010 0.009c-0.799-0.74-1.484-1.587-2.037-2.521l-0.028-0.052c-0.216-0.371-0.023-0.572 0.162-0.757 0.167-0.166 0.372-0.434 0.557-0.65 0.146-0.179 0.271-0.384 0.366-0.604l0.006-0.017c0.043-0.087 0.068-0.188 0.068-0.296 0-0.131-0.037-0.253-0.101-0.357l0.002 0.003c-0.094-0.186-0.836-2.014-1.145-2.758-0.302-0.724-0.609-0.625-0.836-0.637-0.216-0.010-0.464-0.012-0.712-0.012-0.395 0.010-0.746 0.188-0.988 0.463l-0.001 0.002c-0.802 0.761-1.3 1.834-1.3 3.023 0 0.026 0 0.053 0.001 0.079l-0-0.004c0.131 1.467 0.681 2.784 1.527 3.857l-0.012-0.015c1.604 2.379 3.742 4.282 6.251 5.564l0.094 0.043c0.548 0.248 1.25 0.513 1.968 0.74l0.149 0.041c0.442 0.14 0.951 0.221 1.479 0.221 0.303 0 0.601-0.027 0.889-0.078l-0.031 0.004c1.069-0.223 1.956-0.868 2.497-1.749l0.009-0.017c0.165-0.366 0.261-0.793 0.261-1.242 0-0.185-0.016-0.366-0.047-0.542l0.003 0.019c-0.092-0.155-0.34-0.247-0.712-0.434z" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 4v11M7.5 11.5L12 16l4.5-4.5M5 20h14" />
    </svg>
  );
}

function HandHeartIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 10.2S8.4 8.2 8.4 5.7a1.9 1.9 0 0 1 3.6-.9 1.9 1.9 0 0 1 3.6.9c0 2.5-3.6 4.5-3.6 4.5z" />
      <path d="M3 15.5h2.5v5.5H3z" />
      <path d="M5.5 16.2l2.6-1.1c.6-.3 1.3-.3 1.9 0l2.4 1.1h2.4a1.4 1.4 0 0 1 0 2.8h-3.2" />
      <path d="M5.5 19.6l2.7.9c.5.2 1 .3 1.5.3h3.6c.9 0 1.7-.3 2.4-.9l4.3-3.7a1.4 1.4 0 0 0-1.9-2l-3.3 2.4" />
    </svg>
  );
}

function DocIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4M10 12h5M10 16h5" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg className="drawer-end drawer-end-toggle" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function ArrowOutIcon() {
  return (
    <svg className="drawer-end" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 17L17 7M8 7h9v9" />
    </svg>
  );
}

function InfoCircleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16v-4M12 8h.01" />
    </svg>
  );
}

type AppVersionInfo = {
  latest_version: string;
  minimum_version: string;
  update_url: string;
  release_notes: string | Partial<Record<Locale, string>>;
};

function pickReleaseNotes(notes: AppVersionInfo["release_notes"] | undefined, locale: Locale): string {
  if (!notes) return "";
  if (typeof notes === "string") return notes;
  return (
    notes[locale] ||
    notes.en ||
    notes.id ||
    Object.values(notes).find((text) => typeof text === "string" && text) ||
    ""
  );
}

type BranchItem = {
  value: string;
  label: string;
  href?: string;
  icon: ReactNode;
  external?: boolean;
  badge?: string;
  onSelect?: () => void;
};

type BranchSection = {
  key: string;
  label: string;
  children: BranchItem[];
};

const BM_PAD = 3;
const BM_ROW = 36;
const BM_INDENT = 32;
const BM_TRUNK = 11;
const BM_RADIUS = 8;
const BM_MARK = 16;

export function SideMenu() {
  const ui = useUi();
  const { locale } = useLocale();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [showApk, setShowApk] = useState(false);
  const [appInfo, setAppInfo] = useState<AppVersionInfo | null>(null);
  const [versionOpen, setVersionOpen] = useState(false);
  const [installedVer, setInstalledVer] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<Set<string>>(
    () => new Set(["presets", "app", "support"]),
  );
  const openerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const headRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const markerRef = useRef<HTMLSpanElement>(null);
  const openRef = useRef(false);

  useEffect(() => {
    setMounted(true);
    setShowApk(!isInAndroidApp() && !isIos());
    const apk = detectApkVersion();
    if (apk.isApk && apk.version) setInstalledVer(apk.version);
    const controller = new AbortController();
    fetch("/api/app-update", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !data.latest_version) return;
        setAppInfo({
          latest_version: String(data.latest_version),
          minimum_version: String(data.minimum_version || data.latest_version),
          update_url: String(data.update_url || APK_URL),
          release_notes: data.release_notes ?? "",
        });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(
    () => () => {
      clearBrandFlight();
      delete document.documentElement.dataset.menu;
    },
    [],
  );

  const openMenu = useCallback(() => {
    const panel = panelRef.current;
    openRef.current = true;
    const flying = panel && !prefersReducedMotion() ? flyBrand("in", panel, () => undefined) : false;
    if (!flying) clearBrandFlight();
    document.documentElement.dataset.menu = "open";
    setOpen(true);
  }, []);

  const closeMenu = useCallback((refocus = true) => {
    const panel = panelRef.current;
    openRef.current = false;
    const finish = () => {
      delete document.documentElement.dataset.menu;
    };
    const flying = panel && !prefersReducedMotion() ? flyBrand("out", panel, finish) : false;
    if (!flying) {
      clearBrandFlight();
      finish();
    }
    setOpen(false);
    if (refocus) openerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (openRef.current) closeMenu(false);
  }, [pathname, closeMenu]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => closeRef.current?.focus());

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const nodes = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, closeMenu]);

  const [donate, whatsapp] = ui.footer.columns[0].items;
  const legal = ui.footer.columns[1].items;
  const urlActive = isUrlPath(pathname);
  const searchActive = isSearchPath(pathname);
  const historyActive = isHistoryPath(pathname);
  const dismiss = () => closeMenu(false);

  const sections = useMemo<BranchSection[]>(() => {
    const list: BranchSection[] = [
      {
        key: "presets",
        label: ui.menu.groups.presets,
        children: [
          { value: "url", label: ui.menu.items.viaUrl, href: "/", icon: <LinkIcon /> },
          { value: "search", label: ui.menu.items.find, href: "/search", icon: <SearchIcon /> },
          { value: "history", label: ui.menu.items.history, href: "/history", icon: <ClockIcon /> },
        ],
      },
    ];
    const appItems: BranchItem[] = [];
    if (showApk) {
      appItems.push({
        value: "apk",
        label: ui.menu.items.apk,
        href: APK_URL,
        icon: <DownloadIcon />,
        external: true,
      });
    }
    appItems.push({
      value: "version",
      label: ui.menu.items.versionInfo,
      icon: <InfoCircleIcon />,
      badge: appInfo?.latest_version ? `v${appInfo.latest_version}` : undefined,
      onSelect: () => {
        closeMenu(false);
        setVersionOpen(true);
      },
    });
    list.push({
      key: "app",
      label: ui.menu.groups.app,
      children: appItems,
    });
    list.push({
      key: "support",
      label: ui.menu.groups.support,
      children: [
        { value: "whatsapp", label: ui.menu.items.whatsapp, href: whatsapp.href, icon: <WhatsAppIcon />, external: true },
        { value: "donate", label: ui.menu.items.donate, href: donate.href, icon: <HandHeartIcon />, external: true },
      ],
    });
    list.push({
      key: "info",
      label: ui.menu.groups.info,
      children: legal.map((item) => ({
        value: item.href,
        label: item.label,
        href: item.href,
        icon: <DocIcon />,
      })),
    });
    return list;
  }, [ui, showApk, whatsapp.href, donate.href, legal, appInfo?.latest_version]);

  const activeValue = urlActive
    ? "url"
    : searchActive
      ? "search"
      : historyActive
        ? "history"
        : legal.find((item) => item.href === pathname)?.href ?? "";

  const activeSectionIdx = sections.findIndex((s) => s.children.some((kid) => kid.value === activeValue));
  const activeSectionKey = activeSectionIdx >= 0 ? sections[activeSectionIdx].key : "";
  const markerShown = activeSectionIdx >= 0 && openSections.has(activeSectionKey);

  useLayoutEffect(() => {
    const place = (glide: boolean) => {
      const m = markerRef.current;
      const el = headRefs.current[activeSectionIdx];
      if (!m) return;
      const on = Boolean(markerShown && el);
      if (!glide) m.style.transition = "none";
      if (on && el) m.style.top = `${el.offsetTop + (el.offsetHeight - BM_MARK) / 2}px`;
      m.toggleAttribute("data-on", on);
      if (!glide) {
        void m.offsetHeight;
        m.style.transition = "";
      }
    };
    place(true);
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) {
        first = false;
        return;
      }
      place(false);
    });
    if (navRef.current) ro.observe(navRef.current);
    return () => ro.disconnect();
  }, [activeSectionIdx, markerShown, open, sections]);

  const toggleSection = (key: string) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const r = Math.min(BM_RADIUS, BM_ROW / 2 - 2);
  const endX = BM_INDENT - 8;
  const rowY = (k: number) => BM_PAD + k * BM_ROW + BM_ROW / 2;
  const branchPath = (k: number) =>
    `M ${BM_TRUNK} ${rowY(k) - r} A ${r} ${r} 0 0 0 ${BM_TRUNK + r} ${rowY(k)} H ${endX}`;
  const reachPath = (k: number) =>
    `M ${BM_TRUNK} 0 V ${rowY(k) - r} A ${r} ${r} 0 0 0 ${BM_TRUNK + r} ${rowY(k)} H ${endX}`;
  const pathLen = (k: number) => rowY(k) - r + (Math.PI * r) / 2 + (endX - BM_TRUNK - r);

  const drawer = (
    <div className="drawer" data-open={open} inert={!open}>
      <div className="drawer-backdrop" onClick={() => closeMenu()} />
      <div className="drawer-panel" role="dialog" aria-modal="true" aria-label={ui.menu.title} ref={panelRef}>
        <div className="drawer-head">
          <Link className="drawer-logo" href="/" aria-label={ui.header.homeLabel} onClick={dismiss}>
            <AmLogo size={32} />
          </Link>
          <span className="drawer-name">{ui.header.brand}</span>
          <ThemeToggle />
          <button ref={closeRef} type="button" className="drawer-close" aria-label={ui.menu.close} onClick={() => closeMenu()}>
            <CloseIcon />
          </button>
        </div>

        <div className="drawer-nav">
          <nav ref={navRef} className="branched-menu" aria-label={ui.menu.title}>
            <span ref={markerRef} className="branched-menu__marker" aria-hidden="true" />
            {sections.map((section, i) => {
              const isOpen = openSections.has(section.key);
              const bodyH = BM_PAD * 2 + section.children.length * BM_ROW;
              return (
                <div
                  key={section.key}
                  className="branched-menu__section"
                  data-open={isOpen ? "" : undefined}
                >
                  <button
                    ref={(el) => {
                      headRefs.current[i] = el;
                    }}
                    type="button"
                    className="branched-menu__head"
                    aria-expanded={isOpen}
                    onClick={() => toggleSection(section.key)}
                  >
                    <span className="branched-menu__head-label">{section.label}</span>
                    <ChevronDownIcon />
                  </button>
                  <div className="branched-menu__body">
                    <div className="branched-menu__fold">
                      <div className="branched-menu__tree" style={{ height: bodyH }}>
                        <svg className="branched-menu__lines" width={BM_INDENT} height={bodyH} aria-hidden="true">
                          <path
                            className="branched-menu__base"
                            d={`M ${BM_TRUNK} 0 V ${rowY(section.children.length - 1) - r}`}
                          />
                          {section.children.map((kid, k) => (
                            <path key={kid.value} className="branched-menu__base" d={branchPath(k)} />
                          ))}
                          {section.children.map((kid, k) => {
                            const len = pathLen(k);
                            const isActive = kid.value === activeValue;
                            return (
                              <path
                                key={kid.value}
                                className="branched-menu__reach"
                                d={reachPath(k)}
                                style={{
                                  strokeDasharray: len,
                                  strokeDashoffset: isActive ? 0 : len,
                                }}
                              />
                            );
                          })}
                        </svg>
                        {section.children.map((kid) => {
                          const isActive = kid.value === activeValue;
                          const content = (
                            <>
                              <span className="branched-menu__icon" aria-hidden="true">
                                {kid.icon}
                              </span>
                              <span className="branched-menu__label">{kid.label}</span>
                              {kid.badge ? <span className="branched-menu__badge">{kid.badge}</span> : null}
                              {kid.external ? <ArrowOutIcon /> : null}
                            </>
                          );
                          if (kid.onSelect) {
                            return (
                              <button
                                key={kid.value}
                                type="button"
                                className="branched-menu__item"
                                tabIndex={isOpen ? 0 : -1}
                                onClick={kid.onSelect}
                              >
                                {content}
                              </button>
                            );
                          }
                          if (kid.external && kid.href) {
                            return (
                              <a
                                key={kid.value}
                                className="branched-menu__item"
                                href={kid.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                tabIndex={isOpen ? 0 : -1}
                              >
                                {content}
                              </a>
                            );
                          }
                          return (
                            <Link
                              key={kid.value}
                              className="branched-menu__item"
                              href={kid.href || "/"}
                              aria-current={isActive ? "page" : undefined}
                              data-active={isActive ? "" : undefined}
                              tabIndex={isOpen ? 0 : -1}
                              onClick={dismiss}
                            >
                              {content}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </nav>
        </div>
      </div>
    </div>
  );

  const releaseNotes = pickReleaseNotes(appInfo?.release_notes, locale);

  const versionModal = versionOpen ? (
    <div
      className="app-update-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="side-version-title"
      onClick={() => setVersionOpen(false)}
    >
      <div className="app-update-modal" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="app-update-close"
          onClick={() => setVersionOpen(false)}
          aria-label={ui.common.close}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>

        <div className="app-update-icon-wrap">
          <div className="app-update-icon is-optional" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 16v-4M12 8h.01" />
            </svg>
          </div>
        </div>

        <h2 id="side-version-title" className="app-update-title">
          {ui.menu.items.versionInfo}
        </h2>

        <div className="app-update-badges">
          {installedVer ? (
            <>
              <span className="app-update-badge is-current">
                {ui.update.currentVersion}: v{installedVer}
              </span>
              <span className="app-update-arrow" aria-hidden="true">→</span>
            </>
          ) : null}
          <span className="app-update-badge is-target-optional">
            {ui.update.newVersion}: v{appInfo?.latest_version || "1.8"}
          </span>
        </div>

        {releaseNotes ? (
          <div className="app-update-notes-box">
            <span className="app-update-notes-label">{ui.update.releaseNotes}</span>
            <p className="app-update-notes-content">{releaseNotes}</p>
          </div>
        ) : null}

        <div className="app-update-actions">
          <a
            href={appInfo?.update_url || APK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary app-update-primary"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>{ui.menu.items.apk}</span>
          </a>
          <button
            type="button"
            className="app-update-later"
            onClick={() => setVersionOpen(false)}
          >
            {ui.common.close}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="nav-menu">
      <button
        ref={openerRef}
        type="button"
        className="nav-menu-btn"
        aria-label={ui.menu.open}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openMenu}
      >
        <MenuIcon />
      </button>
      {mounted ? createPortal(drawer, document.body) : null}
      {mounted && versionModal ? createPortal(versionModal, document.body) : null}
    </div>
  );
}
