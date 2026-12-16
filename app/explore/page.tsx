import type { Metadata } from "next";
import { DemoBottomNavView } from "@/components/DemoBottomNavView";
import { getLocale } from "@/lib/locale-server";
import { getUi } from "@/lib/ui";

export async function generateMetadata(): Promise<Metadata> {
  const { meta } = getUi(await getLocale());
  const title = `${meta.exploreTitle} | AM Preset Finder`;
  const description = meta.exploreDescription;
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "AM Preset Finder",
      url: "https://amfinder.web.id/explore",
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

export default function ExplorePage() {
  return <DemoBottomNavView enableWebRender={false} initialTab="jelajah" initialQuery="" />;
}
