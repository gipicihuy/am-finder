import { Suspense } from "react";
import type { Metadata } from "next";
import { DemoWebRendererPage } from "@/components/DemoWebRendererPage";

export const metadata: Metadata = {
  title: "WebGL Render | AM Preset Finder",
  robots: { index: false, follow: false },
};

export default function DemoRenderRoutePage() {
  return (
    <Suspense fallback={<div className="web-render-state">Memuat…</div>}>
      <DemoWebRendererPage />
    </Suspense>
  );
}
