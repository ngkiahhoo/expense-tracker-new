import type { OpenStockPosition } from "./stockValuation";

export interface StockInstrumentMapping {
  name: string;
  api_symbol: string;
  exchange: string;
  quote_currency: string;
}

export interface StockPositionWithInstrument extends OpenStockPosition {
  apiSymbol: string | null;
  exchange: string | null;
  quoteCurrency: string | null;
}

export function attachStockInstruments(
  positions: OpenStockPosition[],
  instruments: StockInstrumentMapping[],
): StockPositionWithInstrument[] {
  const instrumentByName = new Map(instruments.map((instrument) => [instrument.name, instrument]));

  return positions.map((position) => {
    const instrument = instrumentByName.get(position.symbol);
    return {
      ...position,
      apiSymbol: instrument?.api_symbol ?? null,
      exchange: instrument?.exchange ?? null,
      quoteCurrency: instrument?.quote_currency ?? null,
    };
  });
}
