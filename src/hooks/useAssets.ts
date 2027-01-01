"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getAssets,
  createAsset,
  updateAsset,
  removeAsset,
  updateAssetMainStatus,
} from "@/services/assetService";
import type { Asset, AssetPayload } from "@/types/asset";
import type { Currency } from "@/types/currency";
import { DEFAULT_CURRENCY, normalizeCurrency } from "@/utils/currency";
import { getOpenStockPositions } from "@/services/stockPositionService";
import type { OpenStockPosition } from "@/utils/stockValuation";
import { getStockQuoteDefaults } from "@/utils/stockValuation";

export default function useAssets(selectedMonth: string) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [stockPositions, setStockPositions] = useState<OpenStockPosition[]>([]);
  const [stockPositionsError, setStockPositionsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const mutation = useRef(false);

  const [assetName, setAssetName] = useState("");
  const [assetValue, setAssetValue] = useState("");
  const [assetCurrency, setAssetCurrency] = useState<Currency>(DEFAULT_CURRENCY);
  const [assetNote, setAssetNote] = useState("");
  const [assetEditingId, setAssetEditingId] = useState<number | null>(null);
  const [stockPositionId, setStockPositionId] = useState("");
  const [stockApiSymbol, setStockApiSymbol] = useState("");
  const [stockExchange, setStockExchange] = useState("");
  const [stockQuoteCurrency, setStockQuoteCurrency] = useState("");
  const [stockLastPrice, setStockLastPrice] = useState("");
  const [stockPriceDate, setStockPriceDate] = useState("");
  const [stockPriceUpdatedAt, setStockPriceUpdatedAt] = useState("");

  const fetchAssets = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getAssets();
      setAssets(data);
      setError("");
    } catch {
      setError("Failed to fetch assets");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchStockPositions = useCallback(async () => {
    try {
      setStockPositions(await getOpenStockPositions());
      setStockPositionsError("");
    } catch (error) {
      setStockPositionsError(error instanceof Error ? error.message : "Failed to load stock holdings.");
    }
  }, []);

  useEffect(() => { const timer = setTimeout(() => void fetchAssets(), 0); return () => clearTimeout(timer); }, [selectedMonth, fetchAssets]);
  useEffect(() => {
    const timer = setTimeout(() => void fetchStockPositions(), 0);
    return () => clearTimeout(timer);
  }, [fetchStockPositions]);
  useEffect(() => {
    const handler = () => {
      void fetchAssets();
      void fetchStockPositions();
    };
    window.addEventListener("asset:updated", handler);
    window.addEventListener("focus", handler);
    return () => {
      window.removeEventListener("asset:updated", handler);
      window.removeEventListener("focus", handler);
    };
  }, [fetchAssets, fetchStockPositions]);

  function selectStockPosition(id: string) {
    setStockPositionId(id);
    setStockLastPrice("");
    setStockPriceDate("");
    setStockPriceUpdatedAt("");

    if (!id) {
      setStockApiSymbol("");
      setStockExchange("");
      setStockQuoteCurrency("");
      return;
    }

    const position = stockPositions.find((item) => item.positionId === id);
    if (!position) return;

    const defaults = getStockQuoteDefaults(position.symbol);
    setAssetName(`${position.symbol} (${position.positionId.slice(0, 8)})`);
    setAssetValue("0");
    setStockApiSymbol(defaults?.apiSymbol ?? "");
    setStockExchange(defaults?.exchange ?? "");
    setStockQuoteCurrency(defaults?.quoteCurrency ?? "");
  }

  async function saveAsset() {
    if (mutation.current) return { success: false, error: "Another change is still saving." };
    mutation.current = true;
    try {
      setLoading(true);
      setError("");

      const linkedToStock = Boolean(stockPositionId);
      if (!assetName.trim() || (!linkedToStock && assetValue === "")) {
        const msg = "Please fill in the asset name and current value.";
        setError(msg);
        return { success: false, error: msg };
      }

      if (linkedToStock && !stockApiSymbol.trim()) {
        const msg = "Enter the Twelve Data symbol for this stock (for example, NVDA).";
        setError(msg);
        return { success: false, error: msg };
      }

      if (linkedToStock && !stockExchange.trim()) {
        const msg = "Enter the US exchange for this stock (for example, NASDAQ or NYSE).";
        setError(msg);
        return { success: false, error: msg };
      }

      if (linkedToStock && !/^[A-Za-z]{3}$/.test(stockQuoteCurrency.trim())) {
        const msg = "Enter a three-letter quote currency such as USD or KRW.";
        setError(msg);
        return { success: false, error: msg };
      }

      const value = linkedToStock && !assetEditingId ? 0 : Number(assetValue);
      if (!Number.isFinite(value)) {
        const msg = "Current value must be a number.";
        setError(msg);
        return { success: false, error: msg };
      }

      const payload: AssetPayload = {
        name: assetName,
        current_value: value,
        currency: assetCurrency,
        note: assetNote,
        stock_position_id: stockPositionId || null,
        stock_api_symbol: linkedToStock ? stockApiSymbol.trim().toUpperCase() : null,
        stock_exchange: linkedToStock ? stockExchange.trim().toUpperCase() : null,
        stock_quote_currency: linkedToStock ? stockQuoteCurrency.trim().toUpperCase() : null,
        stock_last_price: linkedToStock && stockLastPrice ? Number(stockLastPrice) : null,
        stock_price_date: linkedToStock ? stockPriceDate || null : null,
        stock_price_updated_at: linkedToStock ? stockPriceUpdatedAt || null : null,
      };

      const err = assetEditingId
        ? await updateAsset(assetEditingId, payload)
        : await createAsset(payload);

      if (err) {
        const msg = err.message || "Failed to save asset";
        setError(msg);
        return { success: false, error: msg };
      }

      await fetchAssets();
      resetAssetForm();
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save asset";
      setError(msg);
      return { success: false, error: msg };
    } finally {
      mutation.current = false;
      setLoading(false);
    }
  }

  function resetAssetForm() {
    setAssetName("");
    setAssetValue("");
    setAssetCurrency(DEFAULT_CURRENCY);
    setAssetNote("");
    setAssetEditingId(null);
    setStockPositionId("");
    setStockApiSymbol("");
    setStockExchange("");
    setStockQuoteCurrency("");
    setStockLastPrice("");
    setStockPriceDate("");
    setStockPriceUpdatedAt("");
  }

  function startEditAsset(asset: Asset) {
    setAssetEditingId(asset.id);
    setAssetName(asset.name);
    setAssetValue(String(asset.current_value));
    setAssetCurrency(normalizeCurrency(asset.currency));
    setAssetNote(asset.note || "");
    setStockPositionId(asset.stock_position_id ?? "");
    setStockApiSymbol(asset.stock_api_symbol ?? "");
    setStockExchange(asset.stock_exchange ?? "");
    setStockQuoteCurrency(asset.stock_quote_currency ?? "");
    setStockLastPrice(asset.stock_last_price == null ? "" : String(asset.stock_last_price));
    setStockPriceDate(asset.stock_price_date ?? "");
    setStockPriceUpdatedAt(asset.stock_price_updated_at ?? "");
  }

  async function deleteAssetById(id: number) {
    if (mutation.current) return { success: false, error: "Another change is still saving." };
    mutation.current = true;
    try {
      setLoading(true);
      const err = await removeAsset(id);
      if (err) {
        const msg = err.message || "Failed to delete asset";
        setError(msg);
        return { success: false, error: msg };
      }
      await fetchAssets();
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete asset";
      setError(msg);
      return { success: false, error: msg };
    } finally {
      mutation.current = false;
      setLoading(false);
    }
  }

  async function setMainAsset(id: number, isMain: boolean) {
    if (mutation.current) return { success: false, error: "Another change is still saving." };
    mutation.current = true;
    try {
      setLoading(true);
      setError("");

      const err = await updateAssetMainStatus(id, isMain);
      if (err) {
        const msg = err.message || "Failed to update main asset.";
        setError(msg);
        return { success: false, error: msg };
      }

      await fetchAssets();
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to update main asset.";
      setError(msg);
      return { success: false, error: msg };
    } finally {
      mutation.current = false;
      setLoading(false);
    }
  }

  async function setAssetIncluded(id: number, included: boolean) {
    if (mutation.current) return { success: false, error: "Another change is still saving." };
    mutation.current = true;
    try {
      setLoading(true);
      const err = await updateAsset(id, { include_in_total: included });
      if (err) {
        const msg = err.message || "Failed to update total asset setting.";
        setError(msg);
        return { success: false, error: msg };
      }
      await fetchAssets();
      return { success: true };
    } finally {
      mutation.current = false;
      setLoading(false);
    }
  }

  return {
    assets,
    fetchAssets,
    stockPositions,
    stockPositionsError,
    fetchStockPositions,
    loading,
    error,
    assetName,
    setAssetName,
    assetValue,
    setAssetValue,
    assetCurrency,
    setAssetCurrency,
    assetNote,
    setAssetNote,
    assetEditingId,
    stockPositionId,
    selectStockPosition,
    stockApiSymbol,
    setStockApiSymbol,
    stockExchange,
    setStockExchange,
    stockQuoteCurrency,
    setStockQuoteCurrency,
    startEditAsset,
    saveAsset,
    deleteAssetById,
    setMainAsset,
    setAssetIncluded,
    resetAssetForm,
  };
}
