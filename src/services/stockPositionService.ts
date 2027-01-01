import { supabase } from "@/lib/supabase";
import {
  calculateOpenStockPositions,
  type OpenStockPosition,
  type StockTradeForValuation,
} from "@/utils/stockValuation";

export async function getOpenStockPositions(): Promise<OpenStockPosition[]> {
  const { data, error } = await supabase
    .from("stock_trades")
    .select("position_id, symbol, action, invest_amount, start_date, end_date");

  if (error) throw error;

  return calculateOpenStockPositions((data ?? []) as StockTradeForValuation[]);
}
