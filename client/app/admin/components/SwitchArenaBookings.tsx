"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, RefreshCw, Search, Users, CalendarDays, CircleCheck, Clock3 } from "lucide-react";

type SwitchBooking = {
  bookingRef: string;
  customerName: string;
  phone: string;
  tableId: string;
  capacity: number;
  zone: "main" | "gallery" | "vip";
  packagePrice: number;
  extraGuests: number;
  extraGuestRate: number;
  estimatedTotal: number;
  drink: string;
  food: string;
  status: "pending_confirmation" | "confirmed" | "cancelled";
  paymentStatus?: string;
  checkInStatus?: "checked_in" | "not_checked_in";
  checkedInAt?: string | null;
  createdAt: string;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
const money = (value: number) => "₹" + Number(value || 0).toLocaleString("en-IN");
const zoneLabel = (zone: SwitchBooking["zone"]) => zone === "vip" ? "VIP · First floor" : zone === "gallery" ? "Gallery" : "Main floor";
const foodLabel: Record<string, string> = {
  "chilli-chicken": "China Town chilli chicken",
  "pork-bhujia": "Pork bhujia",
  "salt-corn": "Salt corn & pepper",
  "dragon-paneer": "Dragon paneer",
};

export default function SwitchArenaBookings() {
  const [bookings, setBookings] = useState<SwitchBooking[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = useCallback(async () => {
    const token = typeof window === "undefined" ? "" : localStorage.getItem("admin_token");
    if (!token) { setError("Admin sign-in is required to view Switch table bookings."); setLoading(false); return; }
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/admin/switch-arena/bookings`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || "Could not load Switch table bookings.");
      setBookings(Array.isArray(result.data?.bookings) ? result.data.bookings : []);
      setLastUpdated(new Date());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load Switch table bookings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return bookings;
    return bookings.filter((booking) => [
      booking.bookingRef, booking.customerName, booking.phone, booking.tableId,
      booking.drink, foodLabel[booking.food] || booking.food, zoneLabel(booking.zone),
    ].some((value) => String(value || "").toLowerCase().includes(needle)));
  }, [bookings, query]);

  const confirmed = bookings.filter((booking) => booking.status === "confirmed" && booking.paymentStatus === "completed").length;
  const checkedIn = bookings.filter((booking) => booking.paymentStatus === "completed" && booking.checkInStatus === "checked_in").length;
  const notCheckedIn = Math.max(0, confirmed - checkedIn);
  const pending = bookings.filter((booking) => booking.status === "pending_confirmation").length;

  function exportCsv() {
    const columns = ["Booking ref", "Customer", "Phone", "Table", "Seats", "Area", "Package", "Extra guests", "Total", "Drink package", "Food choice", "Payment", "Check-in", "Checked in at", "Booked at"];
    const rows = filtered.map((booking) => [
      booking.bookingRef, booking.customerName, booking.phone, booking.tableId, booking.capacity,
      zoneLabel(booking.zone), booking.packagePrice, booking.extraGuests,
      booking.estimatedTotal || booking.packagePrice, booking.drink, foodLabel[booking.food] || booking.food,
      booking.paymentStatus === "completed" ? "Paid" : "Payment pending", booking.checkInStatus === "checked_in" ? "Checked in" : "Not checked in", booking.checkedInAt ? new Date(booking.checkedInAt).toLocaleString("en-IN") : "", new Date(booking.createdAt).toLocaleString("en-IN"),
    ]);
    const csv = [columns, ...rows].map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "switch-arena-table-bookings.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return <section className="space-y-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-violet-700">Switch Arena · New Year’s Eve</p>
        <h2 className="mt-1 text-2xl font-bold text-slate-900">Table bookings</h2>
        <p className="mt-1 text-sm text-slate-600">Paid table tickets, guest contacts and live check-in status.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> Refresh
        </button>
        <button type="button" onClick={exportCsv} disabled={!filtered.length} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">
          <Download className="h-4 w-4" /> Export CSV
        </button>
      </div>
    </div>

    <div className="grid gap-3 sm:grid-cols-4">
      <article className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-600"><CalendarDays className="h-4 w-4 text-violet-600" /> All bookings</div><strong className="mt-2 block text-2xl text-slate-900">{bookings.length}</strong></article>
      <article className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-600"><Clock3 className="h-4 w-4 text-amber-600" /> Payment pending</div><strong className="mt-2 block text-2xl text-slate-900">{pending}</strong></article>
      <article className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-600"><CircleCheck className="h-4 w-4 text-emerald-600" /> Paid tables</div><strong className="mt-2 block text-2xl text-slate-900">{confirmed}</strong><span className="text-xs text-slate-500">{notCheckedIn} not checked in</span></article>
      <article className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center gap-2 text-sm text-slate-600"><CircleCheck className="h-4 w-4 text-blue-600" /> Checked in</div><strong className="mt-2 block text-2xl text-slate-900">{checkedIn}</strong></article>
    </div>

    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <h3 className="text-lg font-bold text-slate-900">Reservation requests <span className="ml-1 text-sm font-normal text-slate-500">({filtered.length})</span></h3>
      <label className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 sm:max-w-sm">
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search guest, phone, table…" className="w-full bg-transparent text-sm outline-none" />
      </label>
    </div>

    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {loading ? <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">Loading Switch bookings…</div> : filtered.length === 0 ? <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">{bookings.length ? "No bookings match your search." : "No table requests have been submitted yet."}</div> :
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>{["Booking / guest", "Phone", "Table", "Package & choices", "Estimate", "Status"].map((label) => <th key={label} className="px-4 py-3 font-semibold">{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((booking) => <tr key={booking.bookingRef} className="align-top hover:bg-slate-50/70">
                <td className="px-4 py-4"><span className="text-xs font-semibold text-violet-700">{booking.bookingRef}</span><strong className="mt-1 block text-slate-900">{booking.customerName}</strong><span className="mt-1 block text-xs text-slate-500">{new Date(booking.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span></td>
                <td className="px-4 py-4"><a className="font-medium text-blue-700 hover:underline" href={`tel:${booking.phone}`}>{booking.phone}</a></td>
                <td className="px-4 py-4"><strong className="text-slate-900">{booking.tableId} · {booking.capacity} seats</strong><span className="mt-1 block text-xs text-slate-500">{zoneLabel(booking.zone)}</span>{booking.extraGuests > 0 && <span className="mt-1 block text-xs text-slate-500">+{booking.extraGuests} extras @ {money(booking.extraGuestRate)}</span>}</td>
                <td className="max-w-xs px-4 py-4"><strong className="block text-slate-900">{booking.drink}</strong><span className="mt-1 block text-slate-600">{foodLabel[booking.food] || booking.food}</span><span className="mt-1 block text-xs text-slate-500">Package {money(booking.packagePrice)}</span></td>
                <td className="px-4 py-4 font-bold text-slate-900">{money(booking.estimatedTotal || booking.packagePrice)}</td>
                <td className="px-4 py-4"><span className={booking.paymentStatus === "completed" ? "rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700" : "rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800"}>{booking.paymentStatus === "completed" ? "Paid" : "Payment pending"}</span><span className={"mt-2 block rounded-full px-2.5 py-1 text-xs font-semibold " + (booking.checkInStatus === "checked_in" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600")}>{booking.checkInStatus === "checked_in" ? "Checked in" : "Not checked in"}</span>{booking.checkedInAt && <span className="mt-1 block text-xs text-slate-500">{new Date(booking.checkedInAt).toLocaleString("en-IN")}</span>}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <div className="space-y-3 p-3 md:hidden">
          {filtered.map((booking) => <article key={booking.bookingRef} className="rounded-lg border border-slate-200 p-3">
            <div className="flex items-start justify-between gap-3"><div><span className="text-xs font-semibold text-violet-700">{booking.bookingRef}</span><h4 className="font-bold text-slate-900">{booking.customerName}</h4><a className="text-sm text-blue-700" href={`tel:${booking.phone}`}>{booking.phone}</a></div><span className={"rounded-full px-2 py-1 text-[11px] font-semibold " + (booking.paymentStatus === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800")}>{booking.paymentStatus === "completed" ? "Paid" : "Payment pending"}</span></div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><span className="block text-xs text-slate-500">Table</span><strong>{booking.tableId} · {booking.capacity} seats</strong><span className="block text-xs text-slate-500">{zoneLabel(booking.zone)}</span></div><div><span className="block text-xs text-slate-500">Package</span><strong>{money(booking.estimatedTotal || booking.packagePrice)}</strong></div><div><span className="block text-xs text-slate-500">Drink</span>{booking.drink}</div><div><span className="block text-xs text-slate-500">Food</span>{foodLabel[booking.food] || booking.food}</div></div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-sm"><span className="text-slate-500">Entry check-in</span><strong className={booking.checkInStatus === "checked_in" ? "text-blue-700" : "text-slate-600"}>{booking.checkInStatus === "checked_in" ? "Checked in" : booking.paymentStatus === "completed" ? "Not checked in" : "Awaiting payment"}</strong></div>{booking.checkedInAt && <p className="mt-1 text-xs text-slate-500">{new Date(booking.checkedInAt).toLocaleString("en-IN")}</p>}</article>)}
        </div>
      </div>}
    {lastUpdated && <p className="text-right text-xs text-slate-500">Updated {lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</p>}
  </section>;
}
