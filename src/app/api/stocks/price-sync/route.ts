import type { NextRequest } from "next/server";

import {
  ACCESS_COOKIE_NAME,
  isAccessConfigured,
  verifyAccessToken,
} from "@/lib/accessAuth";
import { syncStockAssetPrices } from "@/services/stockPriceSync";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isAccessConfigured()) {
    return Response.json(
      { ok: false, error: "Set APP_ACCESS_PASSWORD to enable manual stock price updates." },
      { status: 403 },
    );
  }
  if (!verifyAccessToken(request.cookies.get(ACCESS_COOKIE_NAME)?.value)) {
    return Response.json({ ok: false, error: "Authentication required." }, { status: 401 });
  }

  try {
    const result = await syncStockAssetPrices();
    return Response.json(result, { status: result.ok ? 200 : 207 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Stock price sync failed.";
    console.error("Manual stock price sync failed", { error: message });
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
