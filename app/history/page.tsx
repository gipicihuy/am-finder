import type { Metadata } from "next";
import { DemoBottomNavView } from "@/components/DemoBottomNavView";
import { getLocale } from "@/lib/locale-server";
import { getUi } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const { history, meta } = getUi(await getLocale());
  const title = `${history.title} | AM Preset Finder`;
  const description = meta.historyDescription;
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "AM Preset Finder",
      url: "https://amfinder.web.id/history",
      title,
      description,
      images: [{ url: "/og-image.png", width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-image.png"],
    },
    robots: { index: false, follow: false },
  };
}

export default function HistoryPage() {
  return <DemoBottomNavView enableWebRender={false} initialTab="history" initialQuery="" />;
}
