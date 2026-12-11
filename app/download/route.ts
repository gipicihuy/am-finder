import { NextResponse } from "next/server";
import { APK_URL } from "@/lib/app-links";
import { getAppUpdateConfig } from "@/lib/app-update";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let target = APK_URL;
  try {
    const config = await getAppUpdateConfig();
    if (config.update_url) target = config.update_url;
  } catch {
    // fallback ke APK_URL
  }

  return NextResponse.redirect(target, {
    status: 307,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}

export const HEAD = GET;
