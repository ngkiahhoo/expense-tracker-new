import type { Currency } from "./currency";

export interface Asset {
  id: number;
  name: string;
  current_value: number;
  currency?: Currency;
  is_main?: boolean;
  include_in_total?: boolean;
  note: string;
  stock_position_id?: string | null;
  stock_api_symbol?: string | null;
  stock_exchange?: string | null;
  stock_quote_currency?: string | null;
  stock_last_price?: number | null;
  stock_price_date?: string | null;
  stock_price_updated_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type AssetPayload = Omit<Asset, "id" | "created_at" | "updated_at">;
