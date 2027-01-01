export interface TwelveDataQuote {
  date: string;
  close: number;
  currency: string;
  exchange: string;
}

export function parseTwelveDataTimeSeries(
  payload: unknown,
  apiSymbol: string,
  exchange: string,
): TwelveDataQuote {
  if (!payload || typeof payload !== "object") {
    throw new Error(`Twelve Data returned no quote for ${apiSymbol} (${exchange}).`);
  }

  const response = payload as {
    status?: string;
    message?: string;
    meta?: { currency?: string; exchange?: string };
    values?: Array<{ datetime?: string; close?: string | number }>;
  };
  if (response.status === "error" || !Array.isArray(response.values)) {
    throw new Error(
      `Twelve Data rejected ${apiSymbol} (${exchange}): ${(response.message || "no daily prices").slice(0, 180)}`,
    );
  }

  const latest = response.values[0];
  const date = latest?.datetime?.slice(0, 10) ?? "";
  const close = Number(latest?.close);
  const currency = response.meta?.currency?.trim().toUpperCase() ?? "";
  const responseExchange = response.meta?.exchange?.trim().toUpperCase() ?? "";
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(close) ||
    close <= 0 ||
    !currency ||
    !responseExchange
  ) {
    throw new Error(`Twelve Data returned an invalid latest close for ${apiSymbol} (${exchange}).`);
  }

  return { date, close, currency, exchange: responseExchange };
}
