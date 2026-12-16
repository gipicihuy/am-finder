import type { Metadata } from "next";
import { DemoBottomNavView } from "@/components/DemoBottomNavView";
import { OG_LOCALES } from "@/lib/i18n";
import { getLocale } from "@/lib/locale-server";
import { getPresetIndex } from "@/lib/preset-cache";
import { getUi } from "@/lib/ui";

export const dynamic = "force-dynamic";

type PageParams = { videoId: string };

export async function generateMetadata({
  params,
}: {
  params: Promise<PageParams>;
}): Promise<Metadata> {
  const { videoId } = await params;
  const cleanId = (videoId || "").trim();
  const locale = await getLocale();
  const { meta } = getUi(locale);
  const canonical = `https://amfinder.web.id/explore/${encodeURIComponent(cleanId)}`;

  const validId = /^\d{15,20}$/.test(cleanId);
  const entry = validId ? (await getPresetIndex()).byVideoId.get(cleanId) : undefined;
  const hasPublicMeta = Boolean(entry && !entry.isYoutube && entry.found);

  const creator = entry?.author?.trim();
  const title = hasPublicMeta && creator
    ? `${creator} — ${meta.exploreTitle} | AM Preset Finder`
    : `${meta.exploreTitle} | AM Preset Finder`;
  const description = hasPublicMeta && entry?.title
    ? entry.title
    : meta.exploreDescription;
  const image = hasPublicMeta && entry?.thumb
    ? [{ url: entry.thumb, alt: creator || title }]
    : [{ url: "/og-image.png", width: 1200, height: 630, alt: title }];

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      siteName: "AM Preset Finder",
      locale: OG_LOCALES[locale],
      url: canonical,
      title,
      description,
      images: image,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: image.map((img) => img.url),
    },
    robots: { index: false, follow: false },
  };
}

export default async function ExploreVideoPage({
  params,
}: {
  params: Promise<PageParams>;
}) {
  const { videoId } = await params;
  return (
    <DemoBottomNavView
      enableWebRender={false}
      initialTab="jelajah"
      initialQuery=""
      initialVideoId={(videoId || "").trim()}
      presetDetail={null}
    />
  );
}
