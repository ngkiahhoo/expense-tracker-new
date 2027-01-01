"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type ApiRecord = { request: unknown; response: unknown; time: string };

function format(value: unknown) {
  if (typeof value === "string") return value;
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

export default function ApiRecordsPage() {
  const [records, setRecords] = useState<ApiRecord[]>([]);
  const [ascending, setAscending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    const result = await supabase.from("api_records").select("request,response,time").order("time", { ascending });
    if (result.error) setError(result.error.message);
    else setRecords((result.data ?? []) as ApiRecord[]);
    setLoading(false);
  }

  useEffect(() => { void load(); }, [ascending]);

  return <main className="min-h-screen w-full bg-zinc-950 p-4 text-white md:p-8">
    <div className="mx-auto flex min-h-[calc(100vh-2rem)] max-w-7xl flex-col">
      <div className="mb-4 flex items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div><h1 className="text-2xl font-bold">API Record</h1><p className="text-sm text-zinc-400">AI request and response history</p></div>
        <div className="flex gap-2"><button type="button" onClick={() => setAscending(v => !v)} className="rounded-xl border border-white/15 px-4 py-2 text-sm">Time: {ascending ? "Oldest" : "Newest"}</button><Link href="/" className="rounded-xl border border-white/15 px-4 py-2 text-sm">Close</Link></div>
      </div>
      {loading && <p className="text-zinc-400">Loading...</p>}
      {error && <p className="text-rose-400">{error}</p>}
      {!loading && !error && <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-white/10"><table className="w-full min-w-[900px] border-collapse text-left text-sm"><thead className="sticky top-0 bg-zinc-900"><tr><th className="border-b border-white/10 p-3">Time</th><th className="border-b border-white/10 p-3">Request</th><th className="border-b border-white/10 p-3">Response</th></tr></thead><tbody>{records.map((record, index) => <tr key={`${record.time}-${index}`} className="align-top hover:bg-white/[0.03]"><td className="whitespace-nowrap border-b border-white/10 p-3 text-zinc-400">{new Date(record.time).toLocaleString()}</td><td className="max-w-[40vw] whitespace-pre-wrap border-b border-white/10 p-3 font-mono text-xs">{format(record.request)}</td><td className="max-w-[40vw] whitespace-pre-wrap border-b border-white/10 p-3 font-mono text-xs">{format(record.response)}</td></tr>)}</tbody></table>{records.length === 0 && <p className="p-6 text-zinc-400">No API records yet.</p>}</div>}
    </div>
  </main>;
}
