"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import Image from "next/image";
import { ArrowLeft, CalendarDays, CircleCheck, Clock3, LogOut, RefreshCw, Search, Users } from "lucide-react";
import styles from "./SwitchArenaOrganiser.module.css";

type SwitchBooking = {
  bookingRef: string; customerName: string; phone: string; tableId: string; capacity: number; zone: "main" | "gallery" | "vip";
  packagePrice: number; extraGuests: number; extraGuestRate: number; estimatedTotal: number; drink: string; food: string;
  preferredSeats: number[]; status: "pending_confirmation" | "confirmed" | "cancelled"; paymentStatus?: string; checkInStatus?: "checked_in" | "not_checked_in"; checkedInAt?: string | null; checkInCount?: number; createdAt: string;
};
const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
const tokenKey = "switch-organiser-token";
const money = (amount: number) => "₹" + Number(amount || 0).toLocaleString("en-IN");
const zoneName = (zone: SwitchBooking["zone"]) => zone === "vip" ? "VIP · first floor" : zone === "gallery" ? "Gallery" : "Main floor";
const foodName: Record<string, string> = { "chilli-chicken": "China Town chilli chicken", "pork-bhujia": "Pork bhujia", "salt-corn": "Salt corn & pepper", "dragon-paneer": "Dragon paneer" };

export default function SwitchArenaOrganiser() {
  const [token, setToken] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [bookings, setBookings] = useState<SwitchBooking[]>([]);
  const [query, setQuery] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  async function loadBookings(authToken: string) {
    setLoading(true); setError("");
    try {
      const response = await fetch(`${API}/api/switch-arena/organiser/bookings`, { headers: { Authorization: `Bearer ${authToken}` }, cache: "no-store" });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || "Could not load bookings.");
      setBookings(result.data.bookings || []); setLastUpdated(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load bookings.");
      if (err instanceof Error && /session|sign in/i.test(err.message)) { sessionStorage.removeItem(tokenKey); setToken(""); }
    } finally { setLoading(false); }
  }

  useEffect(() => {
    const saved = sessionStorage.getItem(tokenKey);
    if (saved) { setToken(saved); void loadBookings(saved); }
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError("");
    try {
      const response = await fetch(`${API}/api/switch-arena/organiser/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || "Could not sign in.");
      sessionStorage.setItem(tokenKey, result.data.token); setToken(result.data.token); setPassword("");
      await loadBookings(result.data.token);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not sign in."); }
    finally { setLoading(false); }
  }

  function signOut() { sessionStorage.removeItem(tokenKey); setToken(""); setBookings([]); setError(""); }

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return bookings;
    return bookings.filter((booking) => [booking.bookingRef, booking.customerName, booking.phone, booking.tableId, booking.drink, foodName[booking.food] || booking.food].some((value) => String(value || "").toLowerCase().includes(needle)));
  }, [bookings, query]);
  const pending = bookings.filter((booking) => booking.status === "pending_confirmation").length;
  const confirmed = bookings.filter((booking) => booking.status === "confirmed" && booking.paymentStatus === "completed").length;\n  const checkedIn = bookings.filter((booking) => booking.paymentStatus === "completed" && booking.checkInStatus === "checked_in").length;\n  const notCheckedIn = Math.max(0, confirmed - checkedIn);
  const requestedValue = bookings.reduce((sum, booking) => sum + Number(booking.estimatedTotal || booking.packagePrice), 0);

  return <main className={styles.page}>
    <header className={styles.header}>
      <a href="/" className={styles.brand} aria-label="Back to Ahibi"><Image src="/images/LogoB.png" alt="Ahibi" width={145} height={44} priority /></a>
      <a href="/switch-arena-tables" className={styles.back}><ArrowLeft size={16} /> Reservation page</a>
    </header>
    {!token ? <section className={styles.loginWrap}>
      <div className={styles.loginCard}>
        <div className={styles.brandLine}><Image src="/switch-arena/switch-logo.webp" alt="Switch Music Arena" width={105} height={60} unoptimized /></div>
        <p className={styles.eyebrow}>ORGANISER ACCESS</p><h1>Switch Arena bookings</h1><p className={styles.sub}>Sign in to view table requests, guest contact details and package selections.</p>
        <form onSubmit={signIn}>
          <label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required /></label>
          <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></label>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <button className={styles.primary} type="submit" disabled={loading}>{loading ? "Signing in…" : "Open organiser dashboard"}</button>
        </form>
      </div>
    </section> : <section className={styles.dashboard}>
      <div className={styles.titleRow}><div><p className={styles.eyebrow}>SWITCH MUSIC ARENA · 31 DECEMBER 2026</p><h1>Table bookings</h1><p>Paid reservations and live entry check-in status.</p></div><div className={styles.actions}><button type="button" onClick={() => void loadBookings(token)} disabled={loading}><RefreshCw size={16} className={loading ? styles.spin : ""} /> Refresh</button><button type="button" onClick={signOut}><LogOut size={16} /> Sign out</button></div></div>
      <div className={styles.stats}><article><span><CalendarDays size={17} /> Requests</span><strong>{bookings.length}</strong><small>All reservations submitted</small></article><article><span><Clock3 size={17} /> Awaiting confirmation</span><strong>{pending}</strong><small>Contact guest to confirm availability</small></article><article><span><CircleCheck size={17} /> Paid tables</span><strong>{confirmed}</strong><small>Razorpay payment captured</small></article><article><span><Users size={17} /> Checked in</span><strong>{checkedIn}</strong><small>{notCheckedIn} paid tables not checked in</small></article></div>
      <div className={styles.listHead}><div><h2>Reservation requests</h2><span>{visible.length} shown</span></div><label className={styles.search}><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, phone, table…" /></label></div>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {loading && bookings.length === 0 ? <div className={styles.empty}>Loading bookings…</div> : visible.length === 0 ? <div className={styles.empty}>{bookings.length ? "No bookings match that search." : "No table requests have been submitted yet."}</div> :
        <div className={styles.bookingList}>{visible.map((booking) => <article className={styles.booking} key={booking.bookingRef}>
          <div className={styles.bookingTop}><div><span className={styles.ref}>{booking.bookingRef}</span><h3>{booking.customerName}</h3><a className={styles.phone} href={`tel:${booking.phone}`}>{booking.phone}</a></div><span className={`${styles.status} ${booking.paymentStatus === "completed" ? styles.confirmed : styles.cancelled}`}>{booking.paymentStatus === "completed" ? "Paid" : "Payment pending"}</span></div>
          <div className={styles.bookingGrid}><div><small>Table</small><strong>{booking.tableId} · {booking.capacity} seats</strong><span>{zoneName(booking.zone)}</span></div><div><small>Drinks included</small><strong>{booking.drink}</strong></div><div><small>Food choice</small><strong>{foodName[booking.food] || booking.food}</strong></div><div><small>Preferred seats</small><strong>{booking.preferredSeats?.length ? booking.preferredSeats.join(", ") : "No preference"}</strong></div><div><small>Package</small><strong>{money(booking.packagePrice)}</strong></div><div><small>Extra guests</small><strong>{booking.extraGuests ? `${booking.extraGuests} × ${money(booking.extraGuestRate)}` : "None"}</strong></div></div>
          <div className={styles.bookingFoot}><span>{new Date(booking.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span><strong>{money(booking.estimatedTotal)}</strong></div><div className={styles.checkInLine}><span>Entry check-in</span><strong className={booking.checkInStatus === "checked_in" ? styles.confirmed : ""}>{booking.checkInStatus === "checked_in" ? "Checked in" : booking.paymentStatus === "completed" ? "Not checked in" : "Awaiting payment"}</strong>{booking.checkedInAt && <small>{new Date(booking.checkedInAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</small>}</div>
        </article>)}</div>}
      <p className={styles.note}>Table-for-2 last-minute additional guests are not included in these requests. If available, the venue charges ₹2,000 per extra guest, payable at the venue.</p>
      {lastUpdated && <p className={styles.updated}>Updated {lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</p>}
    </section>}
  </main>;
}
