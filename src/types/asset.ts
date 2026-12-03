import type { Currency } from "./currency";

export interface Asset {
  id: number;
  name: string;
  current_value: number;
  currency?: Currency;
  is_main?: boolean;
  include_in_total?: boolean;
  note: string;
  created_at: string;
  updated_at: string;
}

export type AssetPayload = Omit<Asset, "id" | "created_at" | "updated_at">;
