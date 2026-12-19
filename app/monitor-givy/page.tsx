import type { Metadata } from "next";
import { MonitorPanel } from "@/components/MonitorPanel";
import "./monitor.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Monitor | AM Preset Finder",
  robots: { index: false, follow: false },
};

export default function MonitorGivyPage() {
  return (
    <article className="monitor" lang="id">
      <MonitorPanel />
      <p className="mn-credit">
        AM Finder oleh{" "}
        <a href="https://www.tiktok.com/@givydev" target="_blank" rel="noopener noreferrer">
          givy
        </a>
      </p>
    </article>
  );
}
