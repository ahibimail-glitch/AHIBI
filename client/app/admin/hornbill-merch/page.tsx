"use client";

import { type FormEvent, useEffect, useState } from "react";
import { getApiUrl } from "@/config";

type Manager = { _id?: string; id?: string; username: string; active: boolean; lastLoginAt?: string | null; createdAt?: string };

export default function HornbillMerchAdminAccountsPage() {
  const [token, setToken] = useState("");
  const [managers, setManagers] = useState<Manager[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [createdAccount, setCreatedAccount] = useState<{username:string;password:string}|null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { setToken(localStorage.getItem("admin_token") || ""); }, []);

  async function load(currentToken = token) {
    if (!currentToken) return;
    setError("");
    try {
      const response = await fetch(getApiUrl("hornbill-festival-merch/admin/managers"), {
        headers: { Authorization: "Bearer " + currentToken },
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Could not load merch accounts.");
      setManagers(payload.data || []);
    } catch (e: any) { setError(e.message || "Could not load merch accounts."); }
  }

  useEffect(() => { if (token) load(token); }, [token]);

  async function createAccount(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setMessage(""); setCreatedAccount(null);
    try {
      const response = await fetch(getApiUrl("hornbill-festival-merch/admin/managers"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ username, password }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Could not create the account.");
      setCreatedAccount({ username, password });
      setUsername(""); setPassword("");
      setMessage("Merch account created. Copy its password now; it cannot be viewed again.");
      await load();
    } catch (e: any) { setError(e.message || "Could not create the account."); }
    finally { setBusy(false); }
  }

  async function setActive(manager: Manager) {
    const id = manager._id || manager.id;
    if (!id) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(getApiUrl("hornbill-festival-merch/admin/managers/" + id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ active: !manager.active }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) throw new Error(payload?.message || "Could not update the account.");
      setMessage(manager.active ? "Merch account disabled." : "Merch account enabled.");
      await load();
    } catch (e: any) { setError(e.message || "Could not update the account."); }
    finally { setBusy(false); }
  }

  if (!token) return <main className="min-h-screen bg-slate-950 p-6 text-white"><div className="mx-auto max-w-3xl rounded-2xl border border-white/10 bg-white/5 p-6"><h1 className="text-2xl font-bold">Hornbill Merch Access</h1><p className="mt-3 text-white/70">Sign in to the Ahibi Admin dashboard first, then open this page to create or disable the organiser’s limited merch account.</p><a className="mt-5 inline-block rounded-lg bg-rose-600 px-4 py-2 font-semibold" href="/admin/login">Open admin login</a></div></main>;

  return <main className="min-h-screen bg-slate-950 p-5 text-white md:p-8">
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-[.2em] text-rose-300">Ahibi · Admin</p><h1 className="mt-1 text-3xl font-bold">Hornbill Merch Access</h1><p className="mt-2 text-sm text-white/60">Create a limited account for the organiser. It can manage only the Hornbill Festival merchandise catalogue.</p></div>
        <a href="/hornbill-merch-admin" target="_blank" className="rounded-lg border border-white/20 px-4 py-2 text-sm font-semibold hover:bg-white/10">Open merch dashboard ↗</a>
      </div>
      {error && <p role="alert" className="mt-5 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
      {message && <p role="status" className="mt-5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</p>}
      {createdAccount && <div className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/10 p-4 text-sm"><b>Share these credentials securely with the organiser:</b><div className="mt-2 grid gap-1 sm:grid-cols-2"><span>Username: <code>{createdAccount.username}</code></span><span>Password: <code>{createdAccount.password}</code></span></div><p className="mt-2 text-amber-100/70">This password is shown only now. The organiser signs in at /hornbill-merch-admin.</p></div>}
      <form onSubmit={createAccount} className="mt-7 grid gap-3 rounded-2xl border border-white/10 bg-white/5 p-5 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <label className="text-sm">Username<input value={username} onChange={e=>setUsername(e.target.value)} minLength={3} maxLength={32} required autoComplete="off" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-white" placeholder="hornbill-vendor"/></label>
        <label className="text-sm">Temporary password<input value={password} onChange={e=>setPassword(e.target.value)} minLength={12} maxLength={72} required autoComplete="new-password" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-white" placeholder="At least 12 characters"/></label>
        <button disabled={busy} className="rounded-lg bg-rose-600 px-5 py-2.5 font-bold disabled:opacity-50">{busy ? "Working…" : "Create merch account"}</button>
      </form>
      <section className="mt-8 overflow-hidden rounded-2xl border border-white/10">
        <div className="border-b border-white/10 px-5 py-4"><h2 className="font-semibold">Organiser accounts</h2></div>
        <div className="divide-y divide-white/10">
          {managers.map(manager=><div key={manager._id||manager.id||manager.username} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div><p className="font-semibold">{manager.username}</p><p className="mt-1 text-xs text-white/50">{manager.active ? "Active" : "Disabled"}{manager.lastLoginAt ? " · Last sign-in " + new Date(manager.lastLoginAt).toLocaleString() : " · Never signed in"}</p></div>
            <button disabled={busy} onClick={()=>setActive(manager)} className="rounded-lg border border-white/20 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50">{manager.active ? "Disable access" : "Enable access"}</button>
          </div>)}
          {!managers.length && <p className="px-5 py-8 text-sm text-white/50">No merch accounts yet.</p>}
        </div>
      </section>
      <p className="mt-6 text-xs text-white/40">The organiser account does not use Ahibi’s general admin console or manage events, bookings, tickets, or other store data.</p>
    </div>
  </main>;
}
