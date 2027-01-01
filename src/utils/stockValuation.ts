export interface StockTradeForValuation {
  position_id: string;
  symbol: string;
  action: string;
  invest_amount: number | string | null;
  start_date?: string | null;
  end_date?: string | null;
}

export interface OpenStockPosition {
  positionId: string;
  symbol: string;
  shares: number;
}

export interface StockQuoteDefaults {
  apiSymbol: string;
  quoteCurrency: string;
  exchange: string;
}

const stockQuoteDefaults: Record<string, StockQuoteDefaults> = {
  "sk海力士": { apiSymbol: "SKHY", quoteCurrency: "USD", exchange: "NASDAQ" },
  nvidia: { apiSymbol: "NVDA", quoteCurrency: "USD", exchange: "NASDAQ" },
  broadcom: { apiSymbol: "AVGO", quoteCurrency: "USD", exchange: "NASDAQ" },
  google: { apiSymbol: "GOOGL", quoteCurrency: "USD", exchange: "NASDAQ" },
};

export function getStockQuoteDefaults(symbol: string): StockQuoteDefaults | null {
  return stockQuoteDefaults[symbol.trim().toLowerCase()] ?? null;
}

export function calculateOpenStockPositions(
  trades: StockTradeForValuation[],
): OpenStockPosition[] {
  const groupedTrades = new Map<string, StockTradeForValuation[]>();

  for (const trade of trades) {
    const positionTrades = groupedTrades.get(trade.position_id) ?? [];
    positionTrades.push(trade);
    groupedTrades.set(trade.position_id, positionTrades);
  }

  const openPositions: OpenStockPosition[] = [];
  for (const [positionId, positionTrades] of groupedTrades) {
    let shares = 0;
    let symbol = positionTrades[0]?.symbol ?? "";
    const orderedTrades = [...positionTrades].sort((a, b) => {
      const dateOrder = `${a.start_date || a.end_date || ""}`.localeCompare(
        `${b.start_date || b.end_date || ""}`,
      );
      if (dateOrder !== 0) return dateOrder;

      const aIsBuy = a.action === "建仓" || a.action === "加仓";
      const bIsBuy = b.action === "建仓" || b.action === "加仓";
      return Number(bIsBuy) - Number(aIsBuy);
    });

    for (const trade of orderedTrades) {
      const quantity = Number(trade.invest_amount ?? 0);
      if (!Number.isFinite(quantity) || quantity <= 0) continue;

      if (trade.action === "建仓" || trade.action === "加仓") {
        shares += quantity;
        if (trade.action === "建仓") symbol = trade.symbol;
      } else if (trade.action === "减仓" || trade.action === "清仓") {
        shares -= Math.min(shares, quantity);
      }
    }

    if (shares > 0) openPositions.push({ positionId, symbol, shares });
  }

  return openPositions;
}

export function calculateStockMarketValue(
  shares: number,
  quotePrice: number,
  fxRate: number,
): number {
  if (!Number.isFinite(shares) || shares <= 0) {
    throw new Error("Stock holding must have a positive share count.");
  }
  if (!Number.isFinite(quotePrice) || quotePrice <= 0) {
    throw new Error("Stock quote must be a positive number.");
  }
  if (!Number.isFinite(fxRate) || fxRate <= 0) {
    throw new Error("Exchange rate must be a positive number.");
  }

  return Math.round((shares * quotePrice * fxRate + Number.EPSILON) * 100) / 100;
}
