"use client";

import { useCallback, useEffect, useState } from "react";
import { getApiUrl } from "@/config";

interface Passenger { name: string; phone?: string | null }
interface Booking {
  orderId: string; bookingRef?: string | null; paymentId?: string | null;
  name?: string; email?: string; phone?: string | null;
  productName?: string; sector?: string; date?: string; slotLabel?: string;
  seats?: number; passengers?: Passenger[]; amount?: number; status?: string; createdAt?: string;
}
interface Lead { name?: string; email?: string; phone?: string | null; packageName?: string; price?: number; duration?: string; createdAt?: string }
interface Summary { confirmedCount: number; confirmedSeats: number; confirmedRevenue: number; pendingCount: number; pendingSeats: number; otherCount: number; leadsCount: number }
interface Dashboard { operator?: { name: string; username: string }; summary: Summary; confirmed: Booking[]; pending: Booking[]; other: Booking[]; leads: Lead[] }

const TOKEN_KEY = "heli_operator_token";
const inr = (n?: number) => "₹" + (Number(n) || 0).toLocaleString("en-IN");
const when = (d?: string) => (d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");
const day = (d?: string) => (d ? new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" }) : "—");

export default function HeliOperatorPage() {
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [data, setData] = useState<Dashboard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"confirmed" | "pending" | "visits">("confirmed");

  useEffect(() => { setToken(localStorage.getItem(TOKEN_KEY)); }, []);
  const signOut = useCallback(() => { localStorage.removeItem(TOKEN_KEY); setToken(null); setData(null); }, []);

  const load = useCallback(async (tkn: string) => {
    setErr(null);
    try {
      const res = await fetch(getApiUrl("heli-2026/operator/dashboard"), { headers: { Authorization: `Bearer ${tkn}` } });
      if (res.status === 401) { localStorage.removeItem(TOKEN_KEY); setToken(null); setData(null); return; }
      const json = await res.json();
      if (json?.success) setData(json.data); else setErr(json?.message || "Could not load the dashboard.");
    } catch { setErr("Could not load the dashboard."); }
  }, []);
  useEffect(() => { if (token) load(token); }, [token, load]);

  async function login() {
    setLoginErr(null); setLoggingIn(true);
    try {
      const res = await fetch(getApiUrl("heli-2026/operator/login"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: username.trim(), password }) });
      const json = await res.json();
      if (res.ok && json?.success && json.data?.token) { localStorage.setItem(TOKEN_KEY, json.data.token); setToken(json.data.token); setData(json.data); setPassword(""); }
      else setLoginErr(json?.message || "Login failed.");
    } catch { setLoginErr("Login failed."); }
    finally { setLoggingIn(false); }
  }

  if (!token) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center px-6">
        <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow">
          <h1 className="text-xl font-bold text-slate-900">Heli Taxi 2026 — Operator</h1>
          <p className="mt-1 text-sm text-slate-500">Sign in to view your bookings.</p>
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" autoCapitalize="none" autoCorrect="off" className="mt-4 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
          <input value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && username.trim() && password && login()} placeholder="Password" type="password" className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
          {loginErr && <p className="mt-2 text-sm text-red-600">{loginErr}</p>}
          <button onClick={login} disabled={loggingIn || !username.trim() || !password} className="mt-4 w-full rounded-xl bg-slate-900 py-2.5 font-semibold text-white disabled:opacity-50">{loggingIn ? "Signing in…" : "Sign in"}</button>
        </div>
      </div>
    );
  }

  if (!data) {
    return <div className="min-h-screen bg-slate-100 flex items-center justify-center text-slate-600">{err ? <div className="text-center"><p className="text-red-600">{err}</p><button onClick={signOut} className="mt-3 text-sm underline">Sign out</button></div> : "Loading your dashboard…"}</div>;
  }

  const s = data.summary;
  const cards: Array<[string, string, string]> = [
    ["Confirmed bookings", `${s.confirmedCount}`, `${s.confirmedSeats} seats · ${inr(s.confirmedRevenue)}`],
    ["Pending payment", `${s.pendingCount}`, `${s.pendingSeats} seats awaiting payment`],
    ["Visits / enquiries", `${s.leadsCount}`, "clicked Book, no payment"],
  ];
  const statusBadge = (st?: string) => {
    const map: Record<string, string> = { completed: "bg-emerald-100 text-emerald-800", created: "bg-amber-100 text-amber-800", settling: "bg-amber-100 text-amber-800", failed: "bg-red-100 text-red-700", no_seats: "bg-red-100 text-red-700", refunded: "bg-slate-200 text-slate-700" };
    const label: Record<string, string> = { completed: "Confirmed", created: "Pending", settling: "Settling", failed: "Failed", no_seats: "No seats", refunded: "Refunded" };
    return <span className={`rounded px-2 py-0.5 text-xs font-medium ${map[st || ""] || "bg-slate-100 text-slate-600"}`}>{label[st || ""] || st}</span>;
  };

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-5">
      <div className="mx-auto max-w-6xl">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Hornbill Heli Taxi 2026 — Operator</h1>
            <p className="text-sm text-slate-500">{data.operator?.name ? `${data.operator.name} · ` : ""}Bookings overview</p>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <button onClick={() => token && load(token)} className="text-slate-500 underline">Refresh</button>
            <button onClick={signOut} className="text-slate-500 underline">Sign out</button>
          </div>
        </div>
        {err && <p className="mt-3 text-sm text-red-600">{err}</p>}

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {cards.map(([label, big, sub]) => (
            <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-500">{label}</p>
              <p className="mt-1 text-3xl font-bold text-slate-900">{big}</p>
              <p className="text-xs text-slate-400">{sub}</p>
            </div>
          ))}
        </div>

        <div className="mt-5 flex gap-2">
          {([["confirmed", `Confirmed (${s.confirmedCount})`], ["pending", `Pending payment (${s.pendingCount})`], ["visits", `Visits (${s.leadsCount})`]] as const).map(([key, label]) => (
            <button key={key} onClick={() => setTab(key)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === key ? "bg-slate-900 text-white" : "bg-white text-slate-700 border border-slate-200"}`}>{label}</button>
          ))}
        </div>

        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {tab === "confirmed" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600"><tr>{["Date", "Slot", "Package / Sector", "Lead passenger", "Seats", "Passengers", "Amount", "Booking ref"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.confirmed.length === 0 ? <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-400">No confirmed bookings yet.</td></tr> :
                    data.confirmed.map((b) => (
                      <tr key={b.orderId}>
                        <td className="px-4 py-3 whitespace-nowrap">{day(b.date)}</td>
                        <td className="px-4 py-3">{b.slotLabel || "—"}</td>
                        <td className="px-4 py-3">{b.productName}{b.sector ? <span className="text-slate-400"> · {b.sector}</span> : ""}</td>
                        <td className="px-4 py-3"><div className="font-medium text-slate-900">{b.name || "—"}</div><div className="text-xs text-slate-500">{b.phone || "—"}</div></td>
                        <td className="px-4 py-3 font-semibold">{b.seats}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">{(b.passengers || []).map((p) => p.name).join(", ") || "—"}</td>
                        <td className="px-4 py-3 font-semibold">{inr(b.amount)}</td>
                        <td className="px-4 py-3 font-mono text-xs">{b.bookingRef || b.orderId}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
          {tab === "pending" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600"><tr>{["Date", "Slot", "Package", "Customer", "Seats", "Amount", "Status", "Started"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.pending.length === 0 ? <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-400">No pending-payment bookings.</td></tr> :
                    data.pending.map((b) => (
                      <tr key={b.orderId}>
                        <td className="px-4 py-3 whitespace-nowrap">{day(b.date)}</td>
                        <td className="px-4 py-3">{b.slotLabel || "—"}</td>
                        <td className="px-4 py-3">{b.productName}</td>
                        <td className="px-4 py-3"><div className="font-medium text-slate-900">{b.name || "—"}</div><div className="text-xs text-slate-500">{b.phone || "—"}</div></td>
                        <td className="px-4 py-3 font-semibold">{b.seats}</td>
                        <td className="px-4 py-3">{inr(b.amount)}</td>
                        <td className="px-4 py-3">{statusBadge(b.status)}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-500">{when(b.createdAt)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <p className="px-4 py-2 text-xs text-slate-400">These started checkout but payment is not completed — not confirmed seats.</p>
            </div>
          )}
          {tab === "visits" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600"><tr>{["Name", "Phone", "Email", "Package interested", "Price", "When"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.leads.length === 0 ? <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-400">No visits yet.</td></tr> :
                    data.leads.map((l, i) => (
                      <tr key={i}>
                        <td className="px-4 py-3 font-medium text-slate-900">{l.name || "—"}</td>
                        <td className="px-4 py-3">{l.phone || "—"}</td>
                        <td className="px-4 py-3 text-slate-600">{l.email || "—"}</td>
                        <td className="px-4 py-3">{l.packageName}{l.duration ? <span className="text-slate-400"> · {l.duration}</span> : ""}</td>
                        <td className="px-4 py-3">{l.price ? inr(l.price) : "—"}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-500">{when(l.createdAt)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <p className="px-4 py-2 text-xs text-slate-400">People who opened a package / clicked Book but did not pay — good follow-up leads.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
