"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type ApiRecord = { id: number; request: unknown; response: unknown; time: string };

function format(value: unknown) {
  if (typeof value === "string") return value;
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function methodOf(request: unknown, response?: unknown) {
  let responseRow: Record<string, unknown> | null = null;
  if (response && typeof response === "object") responseRow = response as Record<string, unknown>;
  else if (typeof response === "string") {
    try { const parsed = JSON.parse(response) as unknown; if (parsed && typeof parsed === "object") responseRow = parsed as Record<string, unknown>; } catch { /* plain text */ }
  }
  if (typeof responseRow?.api === "string") return responseRow.api;
  if (!request || typeof request !== "object") return "Unknown";
  const row = request as Record<string, unknown>;
  if (typeof row.method === "string") return row.method;
  if (typeof row.type === "string") return row.type;
  if (typeof row.api === "string") return row.api;
  if (row.model) return "AI call";
  return "Unknown";
}

export default function ApiRecordsPage() {
  const [records, setRecords] = useState<ApiRecord[]>([]);
  const [ascending, setAscending] = useState(false);
  const [sortColumn, setSortColumn] = useState<"id" | "time">("time");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    const result = await supabase.from("api_records").select("id,request,response,time").order(sortColumn, { ascending });
    if (result.error) setError(result.error.message);
    else setRecords((result.data ?? []) as ApiRecord[]);
    setLoading(false);
  }

  useEffect(() => { void load(); }, [ascending, sortColumn]);

  function toggleSort(column: "id" | "time") {
    if (sortColumn === column) setAscending((current) => !current);
    else { setSortColumn(column); setAscending(true); }
  }

  return <main className="min-h-screen w-full bg-[#e8f1f8] p-4 text-black md:p-8 [&_td]:text-black [&_th]:text-black">
    <div className="mx-auto flex min-h-[calc(100vh-2rem)] max-w-7xl flex-col">
      <div className="mb-4 flex items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div className="flex items-center gap-4"><div><h1 className="text-2xl font-bold text-black">API Record</h1><p className="text-sm text-black">AI request and response history</p></div><div className="flex gap-2"><button type="button" onClick={() => void load()} className="rounded-xl border border-white/15 px-4 py-2 text-sm">Refresh</button><Link href="/" className="rounded-xl border border-white/15 px-4 py-2 text-sm">Close</Link></div></div>
      </div>
      {loading && <p className="text-black">Loading...</p>}
      {error && <p className="text-black">{error}</p>}
      {!loading && !error && <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-white/10"><table className="w-full min-w-[1100px] border-collapse text-left text-sm"><thead className="sticky top-0 bg-zinc-900"><tr><th className="border-b border-r border-white/10 p-0"><button type="button" className="w-full p-3 text-left hover:bg-white/10" onClick={() => toggleSort("id")}>ID {sortColumn === "id" ? (ascending ? "↑" : "↓") : "↕"}</button></th><th className="border-b border-r border-white/10 p-0"><button type="button" className="w-full p-3 text-left hover:bg-white/10" onClick={() => toggleSort("time")}>Time {sortColumn === "time" ? (ascending ? "↑" : "↓") : "↕"}</button></th><th className="border-b border-r border-white/10 p-3">Method</th><th className="border-b border-r border-white/10 p-3">Request</th><th className="border-b border-white/10 p-3">Response</th></tr></thead><tbody>{records.map((record) => <tr key={record.id} className="align-top hover:bg-white/[0.03]"><td className="whitespace-nowrap border-b border-r border-white/10 p-3 text-zinc-400">{record.id}</td><td className="whitespace-nowrap border-b border-r border-white/10 p-3 text-zinc-400">{new Date(record.time).toLocaleString()}</td><td className="whitespace-nowrap border-b border-r border-white/10 p-3 text-cyan-300">{methodOf(record.request)}</td><td className="max-w-[40vw] whitespace-pre-wrap border-b border-r border-white/10 p-3 font-mono text-xs">{format(record.request)}</td><td className="max-w-[40vw] whitespace-pre-wrap border-b border-white/10 p-3 font-mono text-xs">{format(record.response)}</td></tr>)}</tbody></table>{records.length === 0 && <p className="p-6 text-zinc-400">No API records yet.</p>}</div>}
    </div>
  </main>;
}
