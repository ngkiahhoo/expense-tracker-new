"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Download, Pencil, Plus, ReceiptText, RefreshCw, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { copyTextToClipboard } from "@/utils/clipboard";
import { confirmDelete } from "@/utils/confirm";

type Action = "建仓" | "加仓" | "减仓" | "清仓";
type Trade = { id: string; positionId: string; symbol: string; action: Action; startDate: string; endDate: string; buyPrice: string; investAmount: string; buyFee: string; sellPrice: string; sellFee: string; buyReason: string; sellReason: string; rule: string; notes: string };
type StockInstrument = { name: string; api_symbol: string; exchange: string; quote_currency: string };
type StockSyncResponse = { ok?: boolean; updated?: Array<{ assetId: number }>; errors?: Array<{ symbol: string; error: string }>; error?: string };
const actions: Action[] = ["建仓", "加仓", "减仓", "清仓"];
const blank: Trade = { id: "", positionId: "", symbol: "", action: "建仓", startDate: new Date().toISOString().slice(0, 10), endDate: "", buyPrice: "", investAmount: "", buyFee: "", sellPrice: "", sellFee: "", buyReason: "", sellReason: "", rule: "", notes: "" };
const n = (x?: string) => Number(x || 0);
const fmt = (x: number | null) => x === null || !Number.isFinite(x) ? "—" : `$${x.toFixed(2)}`; const fmtRm = (x: number) => `RM${x.toFixed(2)}`;
const qty = (t: Trade) => n(t.investAmount); const fixed2 = (x: number) => x.toFixed(2);
const csvCell = (value: unknown) => { const text = String(value ?? ""); return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; };
const todayIso = () => { const today = new Date(); return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`; };
function fromDb(x: Record<string, unknown>): Trade { return { ...blank, id: String(x.id), positionId: String(x.position_id), symbol: String(x.symbol || ""), action: x.action as Action, startDate: String(x.start_date || ""), endDate: String(x.end_date || ""), buyPrice: String(x.buy_price || ""), investAmount: String(x.invest_amount || ""), buyFee: String(x.buy_fee || ""), sellPrice: String(x.sell_price || ""), sellFee: String(x.sell_fee || ""), buyReason: String(x.buy_reason || ""), sellReason: String(x.sell_reason || ""), rule: String(x.rule || ""), notes: String(x.notes || "") }; }
function toDb(t: Trade) { return { id: t.id, position_id: t.positionId, symbol: t.symbol, action: t.action, start_date: t.startDate || null, end_date: t.endDate || null, buy_price: n(t.buyPrice) || null, invest_amount: qty(t), buy_fee: n(t.buyFee), sell_price: n(t.sellPrice) || null, sell_fee: n(t.sellFee), buy_reason: t.buyReason || null, sell_reason: t.sellReason || null, rule: t.rule || "", notes: t.notes || null }; }

export default function StocksPage() {
  const router = useRouter();
  const stockAssetsLoaded = useRef(false);
  const [stockPriceSyncing, setStockPriceSyncing] = useState(false);
  const [stockPriceSyncResult, setStockPriceSyncResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]), [form, setForm] = useState(blank), [expanded, setExpanded] = useState<string[]>([]), [editing, setEditing] = useState(false), [showForm, setShowForm] = useState(false), [showAssetEditor, setShowAssetEditor] = useState(false), [search, setSearch] = useState(""), [actionFilter, setActionFilter] = useState("全部"), [statusFilter, setStatusFilter] = useState("全部"), [sortBy, setSortBy] = useState("date-desc"), [initialAsset, setInitialAsset] = useState(""), [currentAsset, setCurrentAsset] = useState(""), [symbols, setSymbols] = useState<string[]>([]);
  const [stockInstruments, setStockInstruments] = useState<StockInstrument[]>([]);
  const [showInstrumentManager, setShowInstrumentManager] = useState(false);
  const [showInstrumentForm, setShowInstrumentForm] = useState(false);
  const [editingInstrumentName, setEditingInstrumentName] = useState<string | null>(null);
  const [instrumentNameInUse, setInstrumentNameInUse] = useState(false);
  const [instrumentName, setInstrumentName] = useState("");
  const [instrumentApiSymbol, setInstrumentApiSymbol] = useState("");
  const [instrumentExchange, setInstrumentExchange] = useState("");
  const [instrumentSaving, setInstrumentSaving] = useState(false);
  const [deletingInstrumentName, setDeletingInstrumentName] = useState<string | null>(null);
  const [stockInstrumentLoadError, setStockInstrumentLoadError] = useState("");
  const [stockInstrumentError, setStockInstrumentError] = useState("");

  async function syncStockPrices() {
    if (stockPriceSyncing) return;
    setStockPriceSyncing(true);
    setStockPriceSyncResult(null);

    try {
      const response = await fetch("/api/stocks/price-sync", { method: "POST" });
      const payload = await response.json().catch(() => null) as StockSyncResponse | null;
      if (!payload) throw new Error("The stock price update returned an unreadable response.");

      const updatedCount = payload.updated?.length ?? 0;
      const errors = payload.errors ?? [];
      if (!response.ok && errors.length === 0) {
        throw new Error(payload.error || "Failed to update stock prices.");
      }

      if (errors.length > 0) {
        const firstError = errors[0];
        setStockPriceSyncResult({
          ok: false,
          message: `部分完成：更新 ${updatedCount} 项，${errors.length} 项失败。${firstError.symbol}: ${firstError.error}`,
        });
      } else {
        setStockPriceSyncResult({
          ok: true,
          message: updatedCount > 0
            ? `已更新 ${updatedCount} 个股票 Asset。`
            : "没有已关联的股票 Asset，请先在资产页面关联持仓。",
        });
      }
    } catch (error) {
      setStockPriceSyncResult({
        ok: false,
        message: error instanceof Error ? error.message : "Failed to update stock prices.",
      });
    } finally {
      setStockPriceSyncing(false);
    }
  }

  useEffect(() => {
    supabase.from("stock_trades").select("*").order("created_at", { ascending: false }).then(({ data }) => setTrades((data || []).map(fromDb)));
    supabase.from("stock_instruments").select("name,api_symbol,exchange,quote_currency").order("name").then(({ data, error }) => {
      if (error) { setStockInstrumentLoadError(error.message); return; }
      const instruments = (data || []) as StockInstrument[];
      setStockInstruments(instruments);
      setSymbols(instruments.map((instrument) => instrument.name));
      setStockInstrumentLoadError("");
    });
    supabase.from("stock_settings").select("initial_asset,current_asset").eq("id", 1).maybeSingle().then(({ data, error }) => {
      if (error) { console.error("Failed to load stock assets", error); return; }
      if (data) {
        setInitialAsset(data.initial_asset == null ? "" : String(data.initial_asset));
        setCurrentAsset(data.current_asset == null ? "" : String(data.current_asset));
      }
      stockAssetsLoaded.current = true;
    });
  }, []);
  async function saveStockAssets(nextInitial: string, nextCurrent: string) {
    const initial = nextInitial === "" ? null : Number(nextInitial);
    const current = nextCurrent === "" ? null : Number(nextCurrent);
    if ((initial !== null && !Number.isFinite(initial)) || (current !== null && !Number.isFinite(current))) return;
    const { error } = await supabase.from("stock_settings").upsert({ id: 1, initial_asset: initial, current_asset: current }, { onConflict: "id" });
    if (error) alert(`资产保存失败：${error.message}`);
  }
  useEffect(() => {
    if (!stockAssetsLoaded.current) return;
    const timer = window.setTimeout(() => { void saveStockAssets(initialAsset, currentAsset); }, 350);
    return () => window.clearTimeout(timer);
  }, [initialAsset, currentAsset]);
  const positions = useMemo(() => { const groups = new Map<string, Trade[]>(); trades.forEach(t => groups.set(t.positionId, [...(groups.get(t.positionId) || []), t])); return [...groups].map(([id, items]) => { let shares = 0, cost = 0, feeCost = 0, invested = 0, realized = 0; const afterShares: Record<string, number> = {}, afterAverage: Record<string, number> = {}, tradePnl: Record<string, number> = {}, tradeRate: Record<string, number> = {}, tradeDays: Record<string, number> = {}; const root = items.find(t => t.action === "建仓") || items[0]; const ordered = [...items].sort((a, b) => (a.startDate || a.endDate).localeCompare(b.startDate || b.endDate)); ordered.forEach(t => { if (t.action === "建仓" || t.action === "加仓") { shares += qty(t); cost += n(t.buyPrice) * qty(t); feeCost += n(t.buyFee); invested += n(t.buyPrice) * qty(t) + n(t.buyFee); } else { const beforeShares = shares, sold = Math.min(shares, qty(t)), average = shares ? cost / shares : 0, allocatedBuyFee = beforeShares ? feeCost * sold / beforeShares : 0; const basis = average * sold + allocatedBuyFee, pnl = n(t.sellPrice) * sold - n(t.sellFee) - allocatedBuyFee - average * sold; tradePnl[t.id] = pnl; if (basis > 0) tradeRate[t.id] = pnl / basis; if (root.startDate && t.endDate) tradeDays[t.id] = Math.max(0, Math.floor((new Date(t.endDate).getTime() - new Date(root.startDate).getTime()) / 86400000)); realized += pnl; shares -= sold; cost -= average * sold; feeCost -= allocatedBuyFee; } afterShares[t.id] = shares; afterAverage[t.id] = shares ? cost / shares : 0; }); const close = [...items].reverse().find(t => t.action === "清仓"), endDate = close?.endDate || todayIso(), days = root.startDate ? Math.max(0, Math.floor((new Date(endDate).getTime() - new Date(root.startDate).getTime()) / 86400000)) : null; return { id, items: ordered, root, shares, average: shares ? cost / shares : 0, invested, realized, rate: invested ? realized / invested : null, days, afterShares, afterAverage, tradePnl, tradeRate, tradeDays, closed: items.some(t => t.action === "清仓") || shares === 0 }; }); }, [trades]);
  const positionLabels = new Map(positions.map((p, index) => [p.id, `ID${index + 1}`]));
  const shown = positions.filter(p => (!search || p.root.symbol.toLowerCase().includes(search.toLowerCase())) && (actionFilter === "全部" || p.items.some(t => t.action === actionFilter)) && (statusFilter === "全部" || statusFilter === (p.closed ? "已清仓" : "持仓中"))).sort((a, b) => { if (sortBy === "quantity-desc") return b.shares - a.shares; if (sortBy === "pnl-desc") return b.realized - a.realized; if (sortBy === "pnl-asc") return a.realized - b.realized; if (sortBy === "rate-desc") return (b.rate ?? -Infinity) - (a.rate ?? -Infinity); if (sortBy === "days-desc") return (b.days ?? -1) - (a.days ?? -1); if (sortBy === "status") return Number(a.closed) - Number(b.closed) || b.root.startDate.localeCompare(a.root.startDate); if (sortBy === "symbol-asc") return a.root.symbol.localeCompare(b.root.symbol, "zh-Hans") || b.root.startDate.localeCompare(a.root.startDate); return b.root.startDate.localeCompare(a.root.startDate); });
  const stats = useMemo(() => { const closed = positions.filter(p => p.closed), wins = closed.filter(p => p.realized > 0).reduce((s, p) => s + p.realized, 0), losses = Math.abs(closed.filter(p => p.realized < 0).reduce((s, p) => s + p.realized, 0)); return { invested: trades.filter(t => t.action === "建仓" || t.action === "加仓").reduce((s, t) => s + n(t.buyPrice) * qty(t), 0), fees: trades.reduce((s, t) => s + n(t.buyFee) + n(t.sellFee), 0), realized: positions.reduce((s, p) => s + p.realized, 0), winRate: closed.length ? closed.filter(p => p.realized > 0).length / closed.length : null, profitFactor: losses ? wins / losses : null }; }, [trades, positions]);
  const buy = form.action === "建仓" || form.action === "加仓";
  const parents = positions.filter(p => !p.closed || p.id === form.positionId).map(p => ({ id: p.id, label: `${p.root.symbol}（${positionLabels.get(p.id)}）${p.closed ? " · 已清仓" : ""}` }));
  const set = (field: keyof Trade, value: string) => setForm(x => ({ ...x, [field]: value }));
  async function save() { if (!form.symbol || !form.investAmount || (buy ? !form.buyPrice : !form.sellPrice)) return; const positionId = form.action === "建仓" ? crypto.randomUUID() : form.positionId; if (!positionId) return; let action = form.action; if (action === "减仓") { const held = trades.filter(t => t.positionId === positionId && t.id !== form.id).reduce((s, t) => s + (t.action === "建仓" || t.action === "加仓" ? qty(t) : -qty(t)), 0); if (qty(form) >= held) action = "清仓"; } const next = { ...form, id: form.id || crypto.randomUUID(), positionId, action }; const result = editing ? await supabase.from("stock_trades").update(toDb(next)).eq("id", next.id) : await supabase.from("stock_trades").insert(toDb(next)); if (result.error) { alert(result.error.message); return; } setTrades(x => editing ? x.map(t => t.id === next.id ? next : t) : [next, ...x]); setForm(blank); setEditing(false); setShowForm(false); }
  async function remove(positionId: string) {
    const positionTrades = trades.filter((trade) => trade.positionId === positionId);
    const symbol = positionTrades[0]?.symbol || positionId;
    if (!confirmDelete(`确认删除「${symbol}」整笔持仓吗？这会同时删除 ${positionTrades.length} 条流水，且无法撤销。`)) return;
    const ids = positionTrades.map((trade) => trade.id);
    const result = await supabase.from("stock_trades").delete().in("id", ids);
    if (result.error) { alert(result.error.message); return; }
    setTrades((current) => current.filter((trade) => !ids.includes(trade.id)));
  }
  function toggleInstrumentManager() {
    setShowInstrumentManager((current) => !current);
    setShowInstrumentForm(false);
    setEditingInstrumentName(null);
    setStockInstrumentError("");
  }
  function startCreatingInstrument() {
    setInstrumentName("");
    setInstrumentApiSymbol("");
    setInstrumentExchange("");
    setEditingInstrumentName(null);
    setInstrumentNameInUse(false);
    setStockInstrumentError("");
    setShowInstrumentForm(true);
  }
  async function startEditingInstrument(instrument: StockInstrument) {
    setStockInstrumentError("");
    const { data, error } = await supabase
      .from("stock_trades")
      .select("id")
      .eq("symbol", instrument.name)
      .limit(1);
    if (error) {
      setStockInstrumentError(`无法检查标的是否被流水使用：${error.message}`);
      return;
    }

    setEditingInstrumentName(instrument.name);
    setInstrumentName(instrument.name);
    setInstrumentApiSymbol(instrument.api_symbol);
    setInstrumentExchange(instrument.exchange);
    setInstrumentNameInUse((data?.length ?? 0) > 0);
    setShowInstrumentForm(true);
  }
  async function saveInstrument() {
    const name = instrumentName.trim();
    const apiSymbol = instrumentApiSymbol.trim().toUpperCase();
    const exchange = instrumentExchange.trim().toUpperCase();
    if (!name || !apiSymbol || !exchange) {
      setStockInstrumentError("请填写股票名称、Twelve Data 代码和交易所。");
      return;
    }
    if (stockInstruments.some((instrument) => (
      instrument.name.toLowerCase() === name.toLowerCase()
      && instrument.name !== editingInstrumentName
    ))) {
      setStockInstrumentError("这个股票名称已经登记。请使用已有标的，或更换名称。");
      return;
    }
    if (editingInstrumentName && name !== editingInstrumentName) {
      const { data: references, error } = await supabase
        .from("stock_trades")
        .select("id")
        .eq("symbol", editingInstrumentName)
        .limit(1);
      if (error) {
        setStockInstrumentError(`无法确认标的是否可改名：${error.message}`);
        return;
      }
      if (references?.length) {
        setInstrumentNameInUse(true);
        setStockInstrumentError("已有流水使用这个名称，不能改名；可以修改行情代码或交易所。");
        return;
      }
    }

    setInstrumentSaving(true);
    setStockInstrumentError("");
    try {
      const result = editingInstrumentName
        ? await supabase
          .from("stock_instruments")
          .update({ name, api_symbol: apiSymbol, exchange, quote_currency: "USD", updated_at: new Date().toISOString() })
          .eq("name", editingInstrumentName)
          .select("name,api_symbol,exchange,quote_currency")
          .single()
        : await supabase
          .from("stock_instruments")
          .insert({ name, api_symbol: apiSymbol, exchange, quote_currency: "USD" })
          .select("name,api_symbol,exchange,quote_currency")
          .single();
      const { data, error } = result;
      if (error) {
        setStockInstrumentError(error.message);
        return;
      }

      const instrument = data as StockInstrument;
      setStockInstruments((current) => [
        ...current.filter((item) => item.name !== editingInstrumentName),
        instrument,
      ].sort((a, b) => a.name.localeCompare(b.name)));
      setSymbols((current) => [
        ...current.filter((symbol) => symbol !== editingInstrumentName),
        instrument.name,
      ].sort((a, b) => a.localeCompare(b)));
      setShowInstrumentForm(false);
      setEditingInstrumentName(null);
    } catch (error) {
      setStockInstrumentError(error instanceof Error ? error.message : "保存股票标的失败。");
    } finally {
      setInstrumentSaving(false);
    }
  }
  async function deleteInstrument(instrument: StockInstrument) {
    if (!confirmDelete(`确认删除股票标的「${instrument.name}」吗？此操作无法撤销。`)) return;
    setStockInstrumentError("");
    setDeletingInstrumentName(instrument.name);
    try {
      const { data: references, error: referenceError } = await supabase
        .from("stock_trades")
        .select("id")
        .eq("symbol", instrument.name)
        .limit(1);
      if (referenceError) {
        setStockInstrumentError(`无法检查标的是否被流水使用：${referenceError.message}`);
        return;
      }
      if (references?.length) {
        setStockInstrumentError(`“${instrument.name}”已有流水使用，不能删除。`);
        return;
      }

      const { error } = await supabase
        .from("stock_instruments")
        .delete()
        .eq("name", instrument.name);
      if (error) {
        setStockInstrumentError(error.message);
        return;
      }
      setStockInstruments((current) => current.filter((item) => item.name !== instrument.name));
      setSymbols((current) => current.filter((symbol) => symbol !== instrument.name));
      if (editingInstrumentName === instrument.name) {
        setShowInstrumentForm(false);
        setEditingInstrumentName(null);
      }
    } catch (error) {
      setStockInstrumentError(error instanceof Error ? error.message : "删除股票标的失败。");
    } finally {
      setDeletingInstrumentName(null);
    }
  }
  async function exportData() { const rows: string[] = []; rows.push(["股票流水明细"].map(csvCell).join(",")); rows.push(["持仓ID", "标的", "操作", "买入时间", "卖出时间", "买入价", "卖出价", "数量", "买入手续费", "卖出手续费", "买入原因", "卖出原因", "规则", "备注"].map(csvCell).join(",")); trades.forEach(t => rows.push([positionLabels.get(t.positionId) || t.positionId, t.symbol, t.action, t.startDate, t.endDate, t.buyPrice, t.sellPrice, t.investAmount, t.buyFee, t.sellFee, t.buyReason, t.sellReason, t.rule, t.notes].map(csvCell).join(","))); rows.push(""); rows.push(["持仓统计"].map(csvCell).join(",")); rows.push(["持仓ID", "标的", "累计持仓", "平均成本", "已实现盈亏", "收益率", "持仓天数", "状态"].map(csvCell).join(",")); positions.forEach(p => rows.push([positionLabels.get(p.id) || p.id, p.root.symbol, fixed2(p.shares), fmt(p.average), p.closed ? fmt(p.realized) : "", p.closed && p.rate !== null ? `${(p.rate * 100).toFixed(2)}%` : "", p.closed && p.days !== null ? p.days : "", p.closed ? "已清仓" : "持仓中"].map(csvCell).join(","))); rows.push(""); rows.push(["统计汇总", "累计投入", stats.invested, "已实现盈利", stats.realized, "胜率", stats.winRate === null ? "" : `${(stats.winRate * 100).toFixed(2)}%`, "盈亏比", stats.profitFactor === null ? "" : stats.profitFactor.toFixed(2)].map(csvCell).join(",")); const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8" }); const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `stock-trades-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(link.href); if (!(await copyTextToClipboard(rows.join("\n")))) alert("CSV 已下载，但复制到剪贴板失败。"); }
  return <main className="stocks-page mx-auto max-w-7xl px-4 py-8 text-slate-100"><div className="mb-6 flex items-end justify-between"><div><h1 className="text-3xl font-bold">股票记录</h1></div><div className="flex flex-wrap justify-end gap-2"><Button variant="secondary" onClick={() => void syncStockPrices()} disabled={stockPriceSyncing}><RefreshCw className={`mr-2 size-4 ${stockPriceSyncing ? "animate-spin" : ""}`} />{stockPriceSyncing ? "正在更新..." : "刷新股票 Asset"}</Button><Button variant="secondary" onClick={toggleInstrumentManager}><Pencil className="mr-2 size-4" />管理标的</Button><Button variant="secondary" onClick={exportData}><Download className="mr-2 size-4" />Export data</Button><Button variant="secondary" aria-label="返回记账" title="返回记账" onClick={() => router.push("/")}><ReceiptText className="size-5" /></Button><Button onClick={() => { setForm(blank); setEditing(false); setShowForm(true); }}><Plus className="mr-2 size-4" />新增流水</Button></div></div>
    {stockPriceSyncResult && <p className={`mb-4 text-sm ${stockPriceSyncResult.ok ? "text-emerald-300" : "text-rose-300"}`} role={stockPriceSyncResult.ok ? "status" : "alert"}>{stockPriceSyncResult.message}</p>}
    {showInstrumentManager && (
      <section className="mb-5 rounded-2xl border border-cyan-500/30 bg-slate-900/80 p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">股票标的管理</h2>
            <p className="mt-1 text-xs text-slate-400">管理 Twelve Data 代码和交易所；报价币种固定为 USD。</p>
          </div>
          <Button type="button" variant="secondary" onClick={toggleInstrumentManager}>关闭</Button>
        </div>
        {stockInstrumentLoadError && <p className="mb-3 text-sm text-rose-300" role="alert">无法加载股票标的：{stockInstrumentLoadError}</p>}
        {stockInstrumentError && <p className="mb-3 text-sm text-rose-300" role="alert">{stockInstrumentError}</p>}
        {!showInstrumentForm && (
          <Button type="button" className="mb-4" onClick={startCreatingInstrument}>
            <Plus className="mr-2 size-4" />新增标的及代码
          </Button>
        )}
        {showInstrumentForm && (
          <form className="mb-5 rounded-xl border border-white/10 bg-black/20 p-4" onSubmit={(event) => { event.preventDefault(); void saveInstrument(); }}>
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-medium">{editingInstrumentName ? "编辑股票标的" : "新增股票标的"}</h3>
              <button
                type="button"
                className="text-sm text-slate-400"
                onClick={() => { setShowInstrumentForm(false); setEditingInstrumentName(null); setStockInstrumentError(""); }}
              >
                取消
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-sm">
                股票名称
                <Input required value={instrumentName} disabled={instrumentNameInUse} onChange={(event) => setInstrumentName(event.target.value)} placeholder="Nvidia" />
              </label>
              <label className="text-sm">
                Twelve Data 代码
                <Input required value={instrumentApiSymbol} onChange={(event) => setInstrumentApiSymbol(event.target.value.toUpperCase())} placeholder="NVDA" />
              </label>
              <label className="text-sm">
                交易所
                <Input required value={instrumentExchange} onChange={(event) => setInstrumentExchange(event.target.value.toUpperCase())} placeholder="NASDAQ" />
              </label>
            </div>
            {instrumentNameInUse && <p className="mt-2 text-xs text-amber-300">已有流水使用此标的，名称不能更改；行情代码和交易所仍可编辑。</p>}
            <p className="mt-2 text-xs text-slate-400">报价币种固定为 USD。</p>
            <Button className="mt-4" type="submit" disabled={instrumentSaving}>
              {instrumentSaving ? "保存中..." : "保存标的"}
            </Button>
          </form>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {stockInstruments.length === 0 && <p className="text-sm text-slate-400">还没有登记股票标的。</p>}
          {stockInstruments.map((instrument) => {
            const isUsed = trades.some((trade) => trade.symbol === instrument.name);
            return (
              <article key={instrument.name} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 p-4">
                <div>
                  <p className="font-medium">{instrument.name}</p>
                  <p className="mt-1 text-xs text-slate-400">{instrument.api_symbol} @ {instrument.exchange} · USD</p>
                  {isUsed && <p className="mt-1 text-xs text-amber-300">已有流水：不能删除或改名</p>}
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" onClick={() => void startEditingInstrument(instrument)} disabled={instrumentSaving || deletingInstrumentName !== null}>编辑</Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="text-rose-300"
                    onClick={() => void deleteInstrument(instrument)}
                    disabled={isUsed || instrumentSaving || deletingInstrumentName !== null}
                  >
                    {deletingInstrumentName === instrument.name ? "删除中..." : "删除"}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    )}
    <section className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{[["初始资产", initialAsset ? fmtRm(n(initialAsset)) : "—"], ["现资产", currentAsset ? fmtRm(n(currentAsset)) : "—"], ["已实现盈利", fmt(stats.realized)], ["胜率", stats.winRate === null ? "—" : `${(stats.winRate * 100).toFixed(1)}%`], ["盈亏比", stats.profitFactor === null ? "—" : `${stats.profitFactor.toFixed(2)} : 1`]].map(([label, value]) => <button type="button" key={label} onClick={() => (label === "初始资产" || label === "现资产") && setShowAssetEditor(true)} className="rounded-2xl border border-white/10 bg-white/5 p-4 text-left transition hover:border-cyan-400/50 hover:bg-white/10"><p className="text-xs text-slate-400">{label}</p><p className="mt-1 text-xl font-semibold text-cyan-300">{value}</p>{(label === "初始资产" || label === "现资产") && <p className="mt-2 text-xs text-slate-500">点击编辑</p>}</button>)}</section>
    {showAssetEditor && <section className="mb-5 rounded-2xl border border-cyan-500/30 bg-white/5 p-4"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">编辑资产</h2><button type="button" className="text-sm text-slate-400" onClick={() => setShowAssetEditor(false)}>收起</button></div><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm text-slate-300">初始资产<Input type="number" value={initialAsset} onChange={e => setInitialAsset(e.target.value)} placeholder="可选" /></label><label className="text-sm text-slate-300">现资产<Input type="number" value={currentAsset} onChange={e => setCurrentAsset(e.target.value)} placeholder="可选" /></label></div></section>}
    {showForm && (
      <form className="mb-6 rounded-2xl border border-cyan-500/30 bg-slate-900/80 p-5" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">{editing ? "编辑流水" : "新增流水"}</h2>
          <button type="button" onClick={() => { setForm(blank); setEditing(false); setShowForm(false); }}>取消</button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">
            {form.action === "建仓" ? "股票标的" : "所属持仓"}
            {form.action === "建仓" ? (
              <Select required value={form.symbol} onChange={(event) => set("symbol", event.target.value)}>
                <option value="">请选择</option>
                {symbols.map((symbol) => <option key={symbol}>{symbol}</option>)}
              </Select>
            ) : (
              <Select required value={form.positionId} onChange={(event) => {
                const position = positions.find((item) => item.id === event.target.value);
                setForm((current) => ({ ...current, positionId: event.target.value, symbol: position?.root.symbol || "" }));
              }}>
                <option value="">请选择持仓</option>
                {parents.map((parent) => <option key={parent.id} value={parent.id}>{parent.label}</option>)}
              </Select>
            )}
          </label>
          <label className="text-sm">
            操作类型
            <Select value={form.action} onChange={(event) => setForm((current) => ({
              ...current,
              action: event.target.value as Action,
              positionId: event.target.value === "建仓" ? "" : current.positionId,
            }))}>
              {actions.map((action) => <option key={action}>{action}</option>)}
            </Select>
          </label>
          <label className="text-sm">
            {buy ? "买入时间" : "卖出时间"}
            <Input type="date" value={buy ? form.startDate : form.endDate} onChange={(event) => set(buy ? "startDate" : "endDate", event.target.value)} />
          </label>
          {buy ? (
            <>
              <div className="sm:col-span-2 lg:col-span-4 border-t border-white/15 pt-4 font-semibold text-cyan-300">买入 / 加仓</div>
              <label className="text-sm">买入价<Input required type="number" value={form.buyPrice} onChange={(event) => set("buyPrice", event.target.value)} /></label>
              <label className="text-sm">数量<Input required type="number" value={form.investAmount} onChange={(event) => set("investAmount", event.target.value)} /></label>
              <label className="text-sm">买入手续费<Input type="number" value={form.buyFee} onChange={(event) => set("buyFee", event.target.value)} /></label>
            </>
          ) : (
            <>
              <div className="sm:col-span-2 lg:col-span-4 border-t border-white/15 pt-4 font-semibold text-rose-300">卖出 / 减仓</div>
              <label className="text-sm">卖出价<Input required type="number" value={form.sellPrice} onChange={(event) => set("sellPrice", event.target.value)} /></label>
              <label className="text-sm">卖出数量<Input required type="number" value={form.investAmount} onChange={(event) => set("investAmount", event.target.value)} /></label>
              <label className="text-sm">卖出手续费<Input type="number" value={form.sellFee} onChange={(event) => set("sellFee", event.target.value)} /></label>
            </>
          )}
        </div>
        <Button className="mt-5" type="submit">保存流水</Button>
      </form>
    )}
    <section className="rounded-2xl border border-white/10 bg-white/5 p-4"><div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(220px,1fr)_160px_160px_180px]"><Input className="w-full" placeholder="搜索股票" value={search} onChange={e => setSearch(e.target.value)} /><Select className="w-full" value={actionFilter} onChange={e => setActionFilter(e.target.value)}><option>全部</option>{actions.map(a => <option key={a}>{a}</option>)}</Select><Select className="w-full" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option>全部</option><option>持仓中</option><option>已清仓</option></Select><Select className="w-full" value={sortBy} onChange={e => setSortBy(e.target.value)}><option value="date-desc">按日期（新到旧）</option><option value="quantity-desc">按累计持仓</option><option value="pnl-desc">按盈利（高到低）</option><option value="pnl-asc">按盈利（低到高）</option><option value="rate-desc">按收益率</option><option value="days-desc">按持仓天数</option><option value="status">按状态</option><option value="symbol-asc">按股票名字</option></Select></div><div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-left text-sm"><thead className="text-slate-400"><tr className="border-b border-white/10"><th className="p-3"></th><th className="p-3">标的 / 持仓ID</th><th className="p-3">主记录</th><th className="p-3">累计持仓数量</th><th className="p-3">买/卖价</th><th className="p-3">平均成本</th><th className="p-3">已实现盈亏</th><th className="p-3">收益率</th><th className="p-3">持仓天数</th><th className="p-3">状态</th><th className="p-3">操作</th></tr></thead><tbody>{shown.map(p => { const isOpen = expanded.includes(p.id); return <Fragment key={p.id}><tr className="border-b border-white/5"><td className="p-3"><button onClick={() => setExpanded(x => isOpen ? x.filter(id => id !== p.id) : [...x, p.id])}>{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</button></td><td className="p-3 font-semibold">{p.root.symbol}<span className="ml-2 text-xs text-slate-500">({positionLabels.get(p.id)})</span></td><td className="p-3"><span className="rounded-md bg-sky-400/15 px-2 py-1 text-sky-300">建仓</span> · {p.root.startDate}</td><td className="p-3">{isOpen ? fixed2(qty(p.root)) : fixed2(p.shares)}</td><td className="p-3 text-cyan-300">{isOpen ? fixed2(n(p.root.buyPrice)) : "—"}</td><td className="p-3 text-slate-200">{isOpen ? fixed2(n(p.root.buyPrice)) : fmt(p.average)}</td><td className={`p-3 font-semibold ${p.realized > 0 ? "text-emerald-300" : p.realized < 0 ? "text-rose-300" : "text-slate-400"}`}>{p.closed && !isOpen ? fmt(p.realized) : "—"}</td><td className={`p-3 font-semibold ${p.rate !== null && p.rate > 0 ? "text-emerald-300" : p.rate !== null && p.rate < 0 ? "text-rose-300" : "text-slate-400"}`}>{p.closed && !isOpen && p.rate !== null ? `${(p.rate * 100).toFixed(2)}%` : "—"}</td><td className="p-3">{!isOpen && p.days !== null ? p.days : "—"}</td><td className="p-3">{isOpen ? "—" : <span className={p.closed ? "rounded-md bg-yellow-400/15 px-2 py-1 text-yellow-300" : "rounded-md bg-sky-400/15 px-2 py-1 text-sky-300"}>{p.closed ? "已清仓" : "持仓中"}</span>}</td><td className="p-3"><button className="mr-3 text-cyan-300" onClick={() => { setForm(p.root); setEditing(true); setShowForm(true); }}><Pencil className="size-4" /></button><button className="text-rose-300" onClick={() => void remove(p.id)}><Trash2 className="size-4" /></button></td></tr>{isOpen && p.items.filter(t => t.id !== p.root.id).map(t => <tr key={t.id} className="border-b border-white/5 bg-black/15 text-slate-400"><td></td><td className="p-3 pl-8">↳ {t.symbol}</td><td className="p-3"><span className={t.action === "加仓" ? "rounded-md bg-sky-400/15 px-2 py-1 text-sky-300" : t.action === "减仓" ? "rounded-md bg-orange-400/15 px-2 py-1 text-orange-300" : "rounded-md bg-yellow-400/15 px-2 py-1 text-yellow-300"}>{t.action}</span> · {t.endDate || t.startDate}</td><td className="p-3">{t.action === "清仓" ? `-${fixed2(qty(t))}` : fixed2(p.afterShares[t.id])}</td><td className={`p-3 ${t.buyPrice ? "text-cyan-300" : "text-orange-300"}`}>{fixed2(n(t.buyPrice || t.sellPrice))}</td><td className={`p-3 ${t.action === "清仓" ? "text-orange-300" : "text-slate-200"}`}>{t.action === "清仓" ? fixed2(n(t.sellPrice)) : p.afterShares[t.id] ? fmt(p.afterAverage[t.id]) : "—"}</td><td className={`p-3 font-semibold ${p.tradePnl[t.id] > 0 ? "text-emerald-300" : p.tradePnl[t.id] < 0 ? "text-rose-300" : "text-slate-400"}`}>{t.action === "减仓" || t.action === "清仓" ? fmt(p.tradePnl[t.id]) : "—"}</td><td className={`p-3 font-semibold ${p.tradeRate[t.id] > 0 ? "text-emerald-300" : p.tradeRate[t.id] < 0 ? "text-rose-300" : "text-slate-400"}`}>{t.action === "减仓" || t.action === "清仓" ? `${(p.tradeRate[t.id] * 100).toFixed(2)}%` : "—"}</td><td className="p-3">{t.action === "减仓" || t.action === "清仓" ? p.tradeDays[t.id] : "—"}</td><td className="p-3">{t.id === p.items[p.items.length - 1].id ? <span className={p.closed ? "rounded-md bg-yellow-400/15 px-2 py-1 text-yellow-300" : "rounded-md bg-sky-400/15 px-2 py-1 text-sky-300"}>{p.closed ? "已清仓" : "持仓中"}</span> : "—"}</td><td className="p-3"><button className="mr-3 text-cyan-300" onClick={() => { setForm(t); setEditing(true); setShowForm(true); }}><Pencil className="size-4" /></button><button className="text-rose-300" onClick={() => void remove(p.id)}><Trash2 className="size-4" /></button></td></tr>)}</Fragment>; })}</tbody></table></div></section>
  </main>;
}
