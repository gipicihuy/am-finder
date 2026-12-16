import type { Metadata } from "next";
import { DemoBottomNavView } from "@/components/DemoBottomNavView";
import { isLocale, OG_LOCALES } from "@/lib/i18n";
import { getLocale } from "@/lib/locale-server";
import { getUi } from "@/lib/ui";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}): Promise<Metadata> {
  const { lang } = await searchParams;
  const locale = isLocale(lang) ? lang : await getLocale();
  const { meta } = getUi(locale);
  const title = `${meta.exploreTitle} | AM Preset Finder`;
  const description = meta.exploreDescription;
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "AM Preset Finder",
      locale: OG_LOCALES[locale],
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
  return <DemoBottomNavView enableWebRender={false} initialTab="jelajah" initialQuery="" initialVideoId="" presetDetail={null} />;
}
