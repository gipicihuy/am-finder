import type { Metadata } from "next";
import { DemoBottomNavView } from "@/components/DemoBottomNavView";

export const metadata: Metadata = {
  title: "Demo Bottom Nav | AM Preset Finder",
  robots: {
    index: false,
    follow: false,
  },
};

export default function DemoNavPage() {
  return <DemoBottomNavView enableWebRender={true} initialTab="url" initialQuery="" initialVideoId="" presetDetail={null} />;
}
