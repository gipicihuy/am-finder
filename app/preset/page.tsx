import { notFound } from "next/navigation";
import { Finder } from "@/components/Finder";
import { extractVideoUrl } from "@/lib/tiktok-link";

export default async function PresetFromLink({
  searchParams,
}: {
  searchParams: Promise<{ url?: string; scan?: string }>;
}) {
  const query = await searchParams;
  const url = extractVideoUrl(typeof query.url === "string" ? query.url : undefined);
  if (!url) notFound();
  return <Finder initialMode="url" initialUrl={url} autoScan={query.scan !== "manual"} showSourceLink />;
}
