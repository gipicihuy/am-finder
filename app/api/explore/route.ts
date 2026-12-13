import { getExplorePresets, getRandomExplorePresets } from "@/lib/explore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get("limit") || 36);
    const limit = Math.min(Math.max(limitParam, 1), 60);
    const shuffle = url.searchParams.get("shuffle") === "1";
    const exclude = (url.searchParams.get("exclude") || "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => /^[\w-]{1,40}$/.test(id))
      .slice(0, 24);
    const items = shuffle
      ? await getRandomExplorePresets(limit, exclude)
      : await getExplorePresets(limit);

    return Response.json(
      { ok: true, items, total: items.length },
      {
        headers: {
          "Cache-Control": shuffle
            ? "no-store"
            : "public, s-maxage=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return Response.json({ ok: false, items: [], error: message }, { status: 500 });
  }
}
