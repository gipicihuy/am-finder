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
  const { history, meta } = getUi(locale);
  const title = `${history.title} | AM Preset Finder`;
  const description = meta.historyDescription;
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "AM Preset Finder",
      locale: OG_LOCALES[locale],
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
  return <DemoBottomNavView enableWebRender={false} initialTab="history" initialQuery="" initialVideoId="" presetDetail={null} />;
}
