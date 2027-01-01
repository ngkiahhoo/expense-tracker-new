import { supabase } from "@/lib/supabase";
import {
  calculateOpenStockPositions,
  type StockTradeForValuation,
} from "@/utils/stockValuation";
import {
  attachStockInstruments,
  type StockInstrumentMapping,
  type StockPositionWithInstrument,
} from "@/utils/stockInstruments";

export type StockPositionOption = StockPositionWithInstrument;

export async function getOpenStockPositions(): Promise<StockPositionOption[]> {
  const { data, error } = await supabase
    .from("stock_trades")
    .select("position_id, symbol, action, invest_amount, start_date, end_date");

  if (error) throw error;

  const positions = calculateOpenStockPositions((data ?? []) as StockTradeForValuation[]);
  if (positions.length === 0) return [];

  const { data: instruments, error: instrumentsError } = await supabase
    .from("stock_instruments")
    .select("name, api_symbol, exchange, quote_currency")
    .in("name", [...new Set(positions.map((position) => position.symbol))]);

  if (instrumentsError) throw instrumentsError;

  return attachStockInstruments(positions, (instruments ?? []) as StockInstrumentMapping[]);
}
