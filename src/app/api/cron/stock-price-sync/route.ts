import { createClient } from "@supabase/supabase-js";

import {
  calculateOpenStockPositions,
  calculateStockMarketValue,
  type StockTradeForValuation,
} from "@/utils/stockValuation";
import { parseTwelveDataTimeSeries } from "@/utils/twelveData";

export const dynamic = "force-dynamic";

type StockAsset = {
  id: number;
  currency: string;
  stock_position_id: string;
  stock_api_symbol: string | null;
  stock_exchange: string | null;
  stock_quote_currency: string | null;
};

type StockQuote = {
  date: string;
  close: number;
  currency: string;
  exchange: string;
};

function isAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

async function fetchStockQuote(apiSymbol: string, exchange: string, apiKey: string): Promise<StockQuote> {
  const url = new URL("https://api.twelvedata.com/time_series");
  url.searchParams.set("symbol", apiSymbol);
  url.searchParams.set("exchange", exchange);
  url.searchParams.set("interval", "1day");
  url.searchParams.set("outputsize", "1");
  url.searchParams.set("apikey", apiKey);

  const response = await fetch(url, { cache: "no-store" });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    throw new Error(`Could not fetch Twelve Data quote for ${apiSymbol} (${exchange}).`);
  }
  return parseTwelveDataTimeSeries(payload, apiSymbol, exchange);
}

async function fetchExchangeRate(base: string, quote: string): Promise<number> {
  const response = await fetch(
    `https://api.frankfurter.dev/v2/rate/${encodeURIComponent(base)}/${encodeURIComponent(quote)}`,
    { cache: "no-store" },
  );
  const payload = (await response.json().catch(() => null)) as { rate?: unknown } | null;
  const rate = Number(payload?.rate);
  if (!response.ok || !Number.isFinite(rate) || rate <= 0) {
    throw new Error(`Could not get the ${base}/${quote} exchange rate.`);
  }
  return rate;
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return Response.json(
      { ok: false, error: "Set CRON_SECRET and provide its bearer token." },
      { status: 401 },
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const twelveDataKey = process.env.TWELVE_DATA_API_KEY?.trim();
  if (!supabaseUrl || !supabaseKey || !twelveDataKey) {
    return Response.json(
      { ok: false, error: "Supabase and TWELVE_DATA_API_KEY environment variables are required." },
      { status: 500 },
    );
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { data: linkedAssets, error: assetsError } = await supabase
    .from("assets")
    .select("id, currency, stock_position_id, stock_api_symbol, stock_exchange, stock_quote_currency")
    .not("stock_position_id", "is", null);

  if (assetsError) {
    return Response.json({ ok: false, error: assetsError.message }, { status: 500 });
  }
  if (!linkedAssets?.length) {
    return Response.json({ ok: true, updated: 0, skipped: 0 });
  }

  const assets = linkedAssets as StockAsset[];
  const positionIds = [...new Set(assets.map((asset) => asset.stock_position_id))];
  const { data: tradeRows, error: tradesError } = await supabase
    .from("stock_trades")
    .select("position_id, symbol, action, invest_amount, start_date, end_date")
    .in("position_id", positionIds);

  if (tradesError) {
    return Response.json({ ok: false, error: tradesError.message }, { status: 500 });
  }

  const positions = calculateOpenStockPositions((tradeRows ?? []) as StockTradeForValuation[]);
  const positionById = new Map(positions.map((position) => [position.positionId, position]));
  const quoteCache = new Map<string, Promise<StockQuote>>();
  const fxCache = new Map<string, Promise<number>>();
  const updated: Array<{ assetId: number; symbol: string; value: number; priceDate: string }> = [];
  const errors: Array<{ assetId: number; symbol: string; error: string }> = [];

  for (const asset of assets) {
    const position = positionById.get(asset.stock_position_id);
    const apiSymbol = asset.stock_api_symbol?.trim();
    const exchange = asset.stock_exchange?.trim().toUpperCase();
    const quoteCurrency = asset.stock_quote_currency?.trim().toUpperCase();
    const assetCurrency = asset.currency?.trim().toUpperCase();

    if (!position || position.shares <= 0) {
      errors.push({ assetId: asset.id, symbol: apiSymbol || "", error: "The linked stock position has no open shares." });
      continue;
    }
    if (!apiSymbol || !exchange || !quoteCurrency || !assetCurrency) {
      errors.push({ assetId: asset.id, symbol: position.symbol, error: "Twelve Data ticker, exchange, and quote currency must be configured." });
      continue;
    }

    try {
      const quoteKey = `${exchange}:${apiSymbol}`;
      let quotePromise = quoteCache.get(quoteKey);
      if (!quotePromise) {
        quotePromise = fetchStockQuote(apiSymbol, exchange, twelveDataKey);
        quoteCache.set(quoteKey, quotePromise);
      }
      const quote = await quotePromise;
      if (quote.currency !== quoteCurrency || quote.exchange !== exchange) {
        throw new Error(
          `Twelve Data identified ${apiSymbol} as ${quote.exchange}/${quote.currency}, not ${exchange}/${quoteCurrency}.`,
        );
      }

      let fxRate = 1;
      if (quoteCurrency !== assetCurrency) {
        const fxKey = `${quoteCurrency}:${assetCurrency}`;
        let fxPromise = fxCache.get(fxKey);
        if (!fxPromise) {
          fxPromise = fetchExchangeRate(quoteCurrency, assetCurrency);
          fxCache.set(fxKey, fxPromise);
        }
        fxRate = await fxPromise;
      }

      const marketValue = calculateStockMarketValue(position.shares, quote.close, fxRate);
      const fetchedAt = new Date().toISOString();
      const { error: snapshotError } = await supabase.from("stock_price_snapshots").upsert({
        position_id: position.positionId,
        price_date: quote.date,
        api_symbol: apiSymbol,
        exchange,
        quote_currency: quoteCurrency,
        shares: position.shares,
        unit_price: quote.close,
        asset_currency: assetCurrency,
        fx_rate: fxRate,
        market_value: marketValue,
        fetched_at: fetchedAt,
      }, { onConflict: "position_id,price_date" });

      if (snapshotError) throw new Error(`Could not save price history: ${snapshotError.message}`);

      const { data: updatedAsset, error: updateError } = await supabase
        .from("assets")
        .update({
          current_value: marketValue,
          stock_last_price: quote.close,
          stock_price_date: quote.date,
          stock_price_updated_at: fetchedAt,
          updated_at: fetchedAt,
        })
        .eq("id", asset.id)
        .eq("stock_position_id", position.positionId)
        .select("id")
        .maybeSingle();

      if (updateError) throw new Error(`Could not update asset value: ${updateError.message}`);
      if (!updatedAsset) throw new Error("The stock asset link changed during the update.");

      updated.push({
        assetId: asset.id,
        symbol: apiSymbol,
        value: marketValue,
        priceDate: quote.date,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Stock valuation failed.";
      console.error("Stock asset price sync failed", { assetId: asset.id, symbol: apiSymbol, error: message });
      errors.push({ assetId: asset.id, symbol: apiSymbol, error: message });
    }
  }

  return Response.json(
    { ok: errors.length === 0, updated, errors },
    { status: errors.length === 0 ? 200 : 500 },
  );
}
