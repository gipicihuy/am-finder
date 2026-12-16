import type { Metadata } from "next";
import { DemoBottomNavView } from "@/components/DemoBottomNavView";
import { format, isLocale, OG_LOCALES } from "@/lib/i18n";
import { getLocale } from "@/lib/locale-server";
import { getUi } from "@/lib/ui";

// Dinamis supaya kata kunci di alamat dibaca waktu dibuka, bukan waktu build.
// Pencariannya sendiri tetap jalan dari browser — tidak ada panggilan ke
// TikTok/YouTube di server, jadi bot yang membuka link ini tidak menambah beban.
export const dynamic = "force-dynamic";

type SearchParams = { q?: string; lang?: string };

/** Bersihkan kata kunci dari alamat: buang karakter kontrol, batasi panjang. */
function cleanQuery(raw: string | undefined): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 100);
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const { q, lang } = await searchParams;
  const query = cleanQuery(q);
  const locale = isLocale(lang) ? lang : await getLocale();
  const { meta } = getUi(locale);
  const title = query
    ? `${format(meta.searchQueryTitle, { q: query })} | AM Preset Finder`
    : `${meta.searchTitle} | AM Preset Finder`;
  const description = meta.searchDescription;
  const url = query
    ? `https://amfinder.web.id/search?q=${encodeURIComponent(query)}`
    : "https://amfinder.web.id/search";
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "AM Preset Finder",
      locale: OG_LOCALES[locale],
      url,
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

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { q } = await searchParams;
  return <DemoBottomNavView enableWebRender={false} initialTab="search" initialQuery={cleanQuery(q)} initialVideoId="" presetDetail={null} />;
}
