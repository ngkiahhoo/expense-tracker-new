"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export default function AccessPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const response = await fetch("/api/access/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (response.ok) {
      router.replace("/");
      router.refresh();
    } else {
      setError("密码不正确，请再试一次。");
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-slate-100 flex items-center justify-center">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-xl space-y-5">
        <div>
          <h1 className="text-2xl font-semibold">Private Expense Tracker</h1>
          <p className="mt-2 text-sm text-slate-400">请输入访问密码继续。</p>
        </div>
        <label className="block text-sm">
          <span className="mb-2 block text-slate-300">访问密码</span>
          <input autoFocus type="password" value={password} onChange={event => setPassword(event.target.value)} className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 outline-none focus:border-emerald-400" required />
        </label>
        {error && <p className="text-sm text-rose-400" role="alert">{error}</p>}
        <button disabled={busy} type="submit" className="w-full rounded-lg bg-emerald-500 px-4 py-2 font-medium text-slate-950 disabled:opacity-60">{busy ? "验证中…" : "进入"}</button>
      </form>
    </main>
  );
}
