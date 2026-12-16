import type { Metadata } from "next";
import { DemoBottomNavView } from "@/components/DemoBottomNavView";
import { getLocale } from "@/lib/locale-server";
import { getUi } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const ui = getUi(await getLocale());
  return {
    title: `${ui.menu.items.jelajah} | AM Preset Finder`,
    robots: { index: false, follow: false },
  };
}

export default function ExplorePage() {
  return <DemoBottomNavView enableWebRender={false} initialTab="jelajah" initialQuery="" />;
}
