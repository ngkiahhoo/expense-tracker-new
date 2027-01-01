"use client";

import ActionIconButton from "@/components/ui/ActionIconButton";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Field";
import type { Asset } from "@/types/asset";
import { formatCurrencyAmount, normalizeCurrency } from "@/utils/currency";

interface AssetRecordCardProps {
  asset: Asset;
  onMainChange: (asset: Asset, isMain: boolean) => void | Promise<void>;
  onIncludedChange: (asset: Asset, included: boolean) => void | Promise<void>;
  onEdit: (asset: Asset) => void;
  onDelete: (asset: Asset) => void | Promise<void>;
}

export default function AssetRecordCard({
  asset,
  onMainChange,
  onIncludedChange,
  onEdit,
  onDelete,
}: AssetRecordCardProps) {
  const formattedValue = formatCurrencyAmount(
    Number(asset.current_value),
    normalizeCurrency(asset.currency)
  );

  return (
    <Card variant="muted" padding="sm" className="overflow-hidden">
      <div className="grid gap-4">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="break-words text-lg font-bold">
              {asset.name}
            </div>

            {asset.note && (
              <div className="mt-1 break-words text-sm text-zinc-400">
                {asset.note}
              </div>
            )}
            {asset.stock_position_id && (
              <div className="mt-1 break-words text-xs text-cyan-300">
                Auto-priced · {asset.stock_api_symbol || "stock"}
                {asset.stock_exchange ? ` @ ${asset.stock_exchange}` : ""} ·{" "}
                {asset.stock_last_price == null
                  ? "Waiting for first quote"
                  : `${asset.stock_quote_currency || ""} ${Number(asset.stock_last_price).toFixed(2)} as of ${asset.stock_price_date || "unknown date"}`}
                {asset.stock_price_updated_at
                  ? ` · synced ${new Date(asset.stock_price_updated_at).toLocaleString()}`
                  : ""}
              </div>
            )}
          </div>

          <div
            className="min-w-0 text-right text-lg font-bold text-emerald-300 sm:text-2xl"
            title={formattedValue}
          >
            <span className="break-all">
              {formattedValue}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={asset.include_in_total !== false}
              onChange={(event) => onIncludedChange(asset, event.target.checked)}
              aria-label={`Include ${asset.name} in total assets`}
              className="size-5 accent-cyan-400"
            />
            <span className="hidden sm:inline">Total</span>
          </label>
          <Select
            value={asset.is_main ? "main" : ""}
            onChange={(event) => onMainChange(asset, event.target.value === "main")}
            fieldSize="md"
            className="h-12 rounded-xl"
          >
            <option value="">Not main</option>
            <option value="main">Main</option>
          </Select>

          <ActionIconButton
            kind="edit"
            onClick={() => onEdit(asset)}
            title="Edit asset"
            aria-label="Edit asset"
            className="rounded-xl"
          />

          <ActionIconButton
            kind="delete"
            onClick={() => onDelete(asset)}
            title="Delete asset"
            aria-label="Delete asset"
            className="rounded-xl"
          />
        </div>
      </div>
    </Card>
  );
}
