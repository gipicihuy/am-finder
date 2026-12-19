import { snapshot } from "../../../lib/monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Akses halaman dan API perlu dibatasi bersama di proxy (docs/monitor-givy.md).
export async function GET() {
  return Response.json(
    { ok: true, ...snapshot() },
    { headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" } },
  );
}
