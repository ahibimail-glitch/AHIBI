"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getApiUrl } from "@/config";

type Booking = {
  orderId: string;
  customer: string;
  entryPeople: number;
  entryDays: string[];
  campingPeople: number;
  campingType: string;
  campingDays: string[];
  campingAmount: number;
  isTentBooking: boolean;
  amount: number;
  ticketCount: number;
  campingPassCount: number;
  checkedInCount: number;
  createdAt: string;
};
type Dashboard = {
  bookingCount: number;
  revenue: number;
  ticketsSold: number;
  checkedIn: number;
  campingPasses: number;
  tentPeople: number;
  tentRevenue: number;
  perDay: { day: string; count: number }[];
  bookings: Booking[];
};

const currency = (amount: number) => `₹${Number(amount || 0).toLocaleString("en-IN")}`;
const dateLabel = (value: string) => new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export default function EuphoriaOrganisersPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (activeToken: string) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(getApiUrl("euphoria/organiser/dashboard"), {
        headers: { Authorization: `Bearer ${activeToken}` }, cache: "no-store",
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "Could not load sales.");
      setData(json.data);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load sales.";
      if (message.toLowerCase().includes("session") || message.toLowerCase().includes("sign in")) {
        localStorage.removeItem("euphoria_organiser_token");
        setToken(null);
      }
      setError(message);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem("euphoria_organiser_token");
    if (saved) setToken(saved);
  }, []);
  useEffect(() => { if (token) load(token); }, [token, load]);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch(getApiUrl("euphoria/organiser/login"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "Sign in failed.");
      localStorage.setItem("euphoria_organiser_token", json.data.token);
      setPassword("");
      setToken(json.data.token);
    } catch (e) { setError(e instanceof Error ? e.message : "Sign in failed."); }
    finally { setLoading(false); }
  }

  const maxDay = useMemo(() => Math.max(1, ...(data?.perDay.map((item) => item.count) || [])), [data]);
  function exportCsv() {
    if (!data) return;
    const safeCell = (value: unknown) => {
      const text = String(value ?? "");
      const guarded = /^[\s]*[=+@-]/.test(text) ? `'${text}` : text;
      return `"${guarded.replace(/"/g, '""')}"`;
    };
    const rows = [["Order ID", "Customer", "Entry people", "Entry dates", "Tent reservation", "Camping people", "Camping type", "Camping dates", "Tent amount (INR)", "Entry tickets", "Checked in", "Total paid (INR)", "Booked at"],
      ...data.bookings.map((booking) => [booking.orderId, booking.customer, booking.entryPeople, booking.entryDays.join("; "), booking.isTentBooking ? "YES - TENT" : "NO", booking.campingPeople, booking.campingType, booking.campingDays.join("; "), booking.campingAmount, booking.ticketCount, booking.checkedInCount, booking.amount, new Date(booking.createdAt).toLocaleString("en-IN")])];
    const csv = rows.map((row) => row.map(safeCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "euphoria-paid-bookings.csv"; link.click(); URL.revokeObjectURL(url);
  }

  function signOut() { localStorage.removeItem("euphoria_organiser_token"); setToken(null); setData(null); router.replace("/euphoria-organisers"); }

  if (!token) return (
    <main className="min-h-screen bg-[#f7f6f4] px-4 py-10 flex items-center justify-center">
      <section className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-8 shadow-xl shadow-stone-200/60">
        <div className="mb-7 inline-flex rounded-full bg-red-50 px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] text-red-700">Nova Entertainment · Organiser access</div>
        <h1 className="text-3xl font-black tracking-tight text-stone-900">Euphoria sales</h1>
        <p className="mt-2 text-sm text-stone-500">Sign in to view paid ticket sales, tent reservations, and entry activity.</p>
        <form className="mt-7 space-y-4" onSubmit={signIn}>
          <label className="block text-sm font-semibold text-stone-700">Username<input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required className="mt-1.5 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100" /></label>
          <label className="block text-sm font-semibold text-stone-700">Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="mt-1.5 w-full rounded-xl border border-stone-300 px-4 py-3 outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100" /></label>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button disabled={loading} className="w-full rounded-xl bg-[#d92525] px-4 py-3 font-bold text-white shadow-lg shadow-red-200 transition hover:bg-red-700 disabled:opacity-60">{loading ? "Signing in…" : "Open organiser dashboard"}</button>
        </form>
        <p className="mt-5 text-xs text-stone-400">Sales shown here include completed payments and exclude test bookings.</p>
      </section>
    </main>
  );

  return (
    <main className="min-h-screen bg-[#f7f6f4] px-4 py-6 md:px-8 md:py-9">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div><p className="text-xs font-bold uppercase tracking-[0.22em] text-red-700">Nova Entertainment Nagaland</p><h1 className="mt-1 text-3xl font-black tracking-tight text-stone-900 md:text-4xl">Euphoria organiser dashboard</h1><p className="mt-1 text-sm text-stone-500">Paid and confirmed ticket and tent bookings</p></div>
          <div className="flex gap-2"><button onClick={() => token && load(token)} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50">{loading ? "Refreshing…" : "Refresh"}</button><button onClick={signOut} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50">Sign out</button></div>
        </header>
        {error && <p className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {data && <>
          <section className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Confirmed revenue" value={currency(data.revenue)} accent />
            <Metric label="Paid bookings" value={data.bookingCount.toLocaleString("en-IN")} />
            <Metric label="Tickets sold" value={data.ticketsSold.toLocaleString("en-IN")} />
            <Metric label="Tickets checked in" value={data.checkedIn.toLocaleString("en-IN")} />
            <Metric label="Tent reservations · people" value={data.tentPeople.toLocaleString("en-IN")} />
            <Metric label="Tent revenue" value={currency(data.tentRevenue)} />
          </section>
          <section className="mt-5 grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><div className="flex items-start justify-between"><div><h2 className="text-lg font-bold text-stone-900">Attendance by festival day</h2><p className="mt-1 text-xs text-stone-500">Tickets valid for each day · multi-day passes count once per day</p></div><span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-600">{data.perDay.length} days</span></div>
              {data.perDay.length ? <div className="mt-5 space-y-3">{data.perDay.map((item) => <div key={item.day} className="grid grid-cols-[58px_1fr_40px] items-center gap-3"><span className="text-xs font-semibold text-stone-500">{dateLabel(item.day)}</span><div className="h-2.5 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-gradient-to-r from-red-600 to-orange-400" style={{ width: `${Math.max(5, (item.count / maxDay) * 100)}%` }} /></div><span className="text-right text-sm font-bold text-stone-800">{item.count}</span></div>)}</div> : <p className="mt-8 text-sm text-stone-400">No confirmed tickets yet.</p>}</div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-stone-900">Confirmed orders</h2><p className="mt-1 text-xs text-stone-500">Completed payments only · test orders excluded</p></div><button onClick={exportCsv} className="rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-stone-700">Export CSV</button></div>
              <div className="mt-4 max-h-[530px] overflow-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="sticky top-0 bg-stone-50 text-xs uppercase tracking-wide text-stone-500"><tr><th className="px-3 py-3">Customer / order</th><th className="px-3 py-3">Entry tickets</th><th className="px-3 py-3">Entry dates</th><th className="px-3 py-3">Tent reservation</th><th className="px-3 py-3">Entry check-ins</th><th className="px-3 py-3 text-right">Paid</th></tr></thead><tbody>{data.bookings.map((booking) => <tr key={booking.orderId} className="border-t border-stone-100"><td className="px-3 py-3"><div className="font-semibold text-stone-800">{booking.customer}</div><div className="mt-0.5 text-[11px] text-stone-400">{booking.orderId.slice(-12)} · {new Date(booking.createdAt).toLocaleDateString("en-IN")}</div></td><td className="px-3 py-3 text-stone-600">{booking.ticketCount} ({booking.entryPeople} people)</td><td className="max-w-[160px] px-3 py-3 text-xs text-stone-600">{booking.entryDays.map(dateLabel).join(", ") || "—"}</td><td className="px-3 py-3">{booking.isTentBooking ? <><span className="inline-flex rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-900">Tent reservation</span><div className="mt-1 text-xs text-stone-600">{booking.campingPeople} people · {booking.campingDays.map(dateLabel).join(", ") || "dates n/a"}</div><div className="text-xs font-semibold text-stone-700">{currency(booking.campingAmount)}</div></> : booking.campingPeople ? <><span className="text-xs font-semibold text-stone-600">Camping · {booking.campingType}</span><div className="text-xs text-stone-500">{booking.campingPeople} people</div></> : <span className="text-stone-400">—</span>}</td><td className="px-3 py-3 text-stone-600">{booking.checkedInCount}/{booking.ticketCount}</td><td className="px-3 py-3 text-right font-bold text-stone-900">{currency(booking.amount)}</td></tr>)}{data.bookings.length === 0 && <tr><td colSpan={6} className="px-3 py-12 text-center text-stone-400">No paid and confirmed bookings found.</td></tr>}</tbody></table></div>
            </div>
          </section>
          <p className="mt-4 text-xs text-stone-400">Only completed, non-test payments are included. Tent reservations are labeled and reported separately from festival entry tickets.</p>
        </>}
      </div>
    </main>
  );
}

function Metric({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return <div className={`rounded-2xl border p-5 shadow-sm ${accent ? "border-red-200 bg-gradient-to-br from-red-700 to-[#a91421] text-white" : "border-stone-200 bg-white text-stone-900"}`}><p className={`text-sm ${accent ? "text-red-100" : "text-stone-500"}`}>{label}</p><p className="mt-2 text-3xl font-black tracking-tight">{value}</p></div>;
}
