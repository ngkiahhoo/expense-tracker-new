import { syncStockAssetPrices } from "@/services/stockPriceSync";

export const dynamic = "force-dynamic";

function isCronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret) && request.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return Response.json(
      { ok: false, error: "Set CRON_SECRET and provide its bearer token." },
      { status: 401 },
    );
  }

  try {
    const result = await syncStockAssetPrices();
    return Response.json(result, { status: result.ok ? 200 : 500 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Stock price sync failed.";
    console.error("Scheduled stock price sync failed", { error: message });
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
