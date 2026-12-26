"use client";

import { useEffect, useId, useState } from "react";
import type { CSSProperties } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Armchair, Check, ChevronLeft, ChevronRight, Crown, Info, LogIn, Minus, Plus, Sparkles, Users, X, ZoomIn, ZoomOut } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import styles from "./SwitchArenaTables.module.css";

type Zone = "main" | "gallery" | "vip";
type Table = { id: string; capacity: number; zone: Zone; label: string; price: number };
type Guide = "manager" | "waiter" | "chef";
type FoodChoice = "chilli-chicken" | "pork-bhujia" | "salt-corn" | "dragon-paneer";
type PaidTicket = { bookingRef: string; qrCode: string; ticketType: string; eventId: string };
type PaymentProof = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayCheckout = new (options: Record<string, unknown>) => { open: () => void; on: (event: string, callback: (payload: any) => void) => void };
const getRazorpay = () => (window as Window & { Razorpay?: RazorpayCheckout }).Razorpay;

async function loadRazorpay() {
  if (getRazorpay()) return true;
  return new Promise<boolean>((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(Boolean(getRazorpay()));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}
type SavedSelection = { id: string; seats: number[]; extra: number; drink: string; food: FoodChoice };

const zones: { id: Zone; name: string; detail: string }[] = [
  { id: "main", name: "Main floor", detail: "Standard tables" },
  { id: "gallery", name: "Gallery", detail: "Gallery tables" },
  { id: "vip", name: "VIP · First floor", detail: "VIP tables" },
];
const tableOptions: { key: string; zone: Zone; capacity: number; name: string }[] = [
  { key: "main-2", zone: "main", capacity: 2, name: "Table for 2" },
  { key: "main-4", zone: "main", capacity: 4, name: "Table for 4" },
  { key: "gallery-4", zone: "gallery", capacity: 4, name: "Table for 4" },
  { key: "main-6", zone: "main", capacity: 6, name: "Table for 6" },
  { key: "gallery-6", zone: "gallery", capacity: 6, name: "Table for 6" },
  { key: "main-8", zone: "main", capacity: 8, name: "Table for 8" },
  { key: "vip-8", zone: "vip", capacity: 8, name: "Table for 8" },
  { key: "vip-10", zone: "vip", capacity: 10, name: "Table for 10" },
];
const priceByCapacity: Record<number, number> = { 2: 10000, 4: 15000, 6: 18000, 8: 20000, 10: 25000 };
function makeTables(zone: Zone, capacity: number, count: number, prefix: string, label: string): Table[] {
  return Array.from({ length: count }, (_, i) => ({ id: prefix + String(i + 1).padStart(2, "0"), capacity, zone, label, price: priceByCapacity[capacity] }));
}
const tables: Table[] = [
  ...makeTables("main", 2, 6, "M2-", "Table for 2"),
  ...makeTables("main", 4, 17, "M4-", "Table for 4"),
  ...makeTables("main", 6, 3, "M6-", "Table for 6"),
  ...makeTables("main", 8, 6, "M8-", "Table for 8"),
  ...makeTables("gallery", 4, 2, "G4-", "Gallery table for 4"),
  ...makeTables("gallery", 6, 1, "G6-", "Gallery table for 6"),
  ...makeTables("vip", 8, 2, "V8-", "VIP table for 8"),
  ...makeTables("vip", 10, 4, "V10-", "VIP table for 10"),
];
const guides: { id: Guide; name: string; role: string; message: string }[] = [
  { id: "manager", name: "Alex", role: "Venue manager", message: "Welcome to Switch Arena! Let me help you find the right table for your group." },
  { id: "waiter", name: "Maya", role: "Guest host", message: "Tap a table on the floor plan or use the list, then choose the package for your table." },
  { id: "chef", name: "Dev", role: "Chef", message: "Every reservation includes fruit salad and peanut fry. Choose one food item for your table." },
];
const drinksByCapacity: Record<number, string[]> = {
  2: ["Jameson bottle", "Absolut bottle", "Baileys bottle"],
  4: ["Jameson bottle", "Absolut bottle", "Baileys bottle", "Jägermeister bottle + 5 Red Bull"],
  6: ["Jameson x 2 bottles", "Absolut x 2 bottles", "Baileys x 2 bottles", "Jägermeister x 1 bottle + 5 Red Bull"],
  8: ["Jameson x 2 bottles", "Absolut x 2 bottles", "Baileys x 2 bottles", "Jägermeister x 1 bottle + bucket of beer"],
  10: ["Jameson x 2 bottles", "Absolut x 2 bottles", "Baileys x 2 bottles", "Jägermeister x 1 bottle + bucket of beer"],
};
const foodChoices: { id: FoodChoice; label: string; type: "Non-veg" | "Vegetarian" }[] = [
  { id: "chilli-chicken", label: "China Town chilli chicken", type: "Non-veg" },
  { id: "pork-bhujia", label: "Pork bhujia", type: "Non-veg" },
  { id: "salt-corn", label: "Salt corn & pepper", type: "Vegetarian" },
  { id: "dragon-paneer", label: "Dragon paneer", type: "Vegetarian" },
];
const galleryImages = [
  { key: "switch-venue-01.webp", alt: "Switch Arena lounge with tables and warm accent lighting" },
  { key: "switch-venue-02.webp", alt: "Switch Arena seating and lounge area" },
  { key: "switch-venue-03.webp", alt: "Switch Arena tables, chairs and interior lighting" },
  { key: "switch-venue-04.webp", alt: "Switch Arena lounge seating" },
];
const storageKey = "switch-arena-selection-v3";
const money = (n: number) => `\u20B9${n.toLocaleString("en-IN")}`;
const allSeats = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const defaultFood: FoodChoice = "chilli-chicken";

function TableDrawing({ table, selected = false }: { table: Table; selected?: boolean }) {
  const id = useId().replace(/:/g, "");
  return <svg viewBox="0 0 100 100" className={`${styles.drawing} ${selected ? styles.chosenDrawing : ""}`} aria-hidden="true">
    <defs><radialGradient id={id}><stop offset="0%" stopColor="#f6e1b3" /><stop offset="75%" stopColor="#bc8b4d" /><stop offset="100%" stopColor="#73502e" /></radialGradient></defs>
    {allSeats(table.capacity).map((seat) => {
      const a = (seat - 1) / table.capacity * Math.PI * 2 - Math.PI / 2;
      const x = 50 + Math.cos(a) * 38, y = 50 + Math.sin(a) * 38;
      return <rect key={seat} x={x - 7} y={y - 5} width="14" height="10" rx="4" transform={`rotate(${a * 180 / Math.PI + 90} ${x} ${y})`} className={styles.chair} />;
    })}
    <circle cx="50" cy="52" r="28" fill="#51361d" opacity=".35" />
    <circle cx="50" cy="49" r="27" fill={`url(#${id})`} stroke="#76532e" strokeWidth="2" />
    <text x="50" y="54" textAnchor="middle" className={styles.drawingNumber}>{table.capacity}</text>
  </svg>;
}

function position(index: number, zone: Zone) {
  if (zone === "main") return { left: `${17 + (index % 7) * 11}%`, top: `${29 + Math.floor(index / 7) * 17}%` };
  const columns = 3;
  return { left: `${31 + (index % columns) * 19}%`, top: index < columns ? "37%" : "69%" };
}

export default function SwitchArenaTables() {
  const router = useRouter();
  const { user, isAuthenticated, loading } = useAuth({ redirectPath: null });
  const [tableOptionKey, setTableOptionKey] = useState("main-2");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [seats, setSeats] = useState<number[]>([]);
  const [extra, setExtra] = useState(0);
  const [drink, setDrink] = useState("");
  const [food, setFood] = useState<FoodChoice>(defaultFood);
  const [mode, setMode] = useState<"map" | "list">("map");
  const [guide, setGuide] = useState<Guide>("manager");
  const [zoom, setZoom] = useState(1);
  const [ready, setReady] = useState(false);
  const [review, setReview] = useState(false);
  const [holdNoticeOpen, setHoldNoticeOpen] = useState(false);
  const [bookingRef, setBookingRef] = useState<string | null>(null);
  const [bookingHoldExpiresAt, setBookingHoldExpiresAt] = useState<number | null>(null);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState<number | null>(null);
  const [paidTicket, setPaidTicket] = useState<PaidTicket | null>(null);
  const [confirmedTickets, setConfirmedTickets] = useState<PaidTicket[]>([]);
  const [paymentProof, setPaymentProof] = useState<PaymentProof | null>(null);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingError, setBookingError] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [galleryImage, setGalleryImage] = useState<number | null>(null);
  const [assetSources, setAssetSources] = useState<Record<string, string>>({});
  const selected = tables.find((t) => t.id === selectedId);
  const selectedOption = tableOptions.find((option) => option.key === tableOptionKey) || tableOptions[0];
  const zone = selectedOption.zone;
  const visible = tables.filter((table) => table.zone === zone && table.capacity === selectedOption.capacity);
  const host = guides.find((g) => g.id === guide)!;
  const drinkOptions = selected ? drinksByCapacity[selected.capacity] : [];

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey) || sessionStorage.getItem("switch-arena-selection-v2");
      if (raw) {
        const saved = JSON.parse(raw) as Partial<SavedSelection> & { id?: string };
        const table = tables.find((t) => t.id === saved.id);
        if (table) {
          setSelectedId(table.id);
          setTableOptionKey(`${table.zone}-${table.capacity}`);
          const valid = Array.isArray(saved.seats) ? allSeats(table.capacity).filter((n) => saved.seats?.includes(n)) : [];
          setSeats(Array.isArray(saved.seats) ? valid : allSeats(table.capacity));
          setExtra(table.capacity === 2 ? 0 : (Number.isInteger(saved.extra) ? Math.max(0, Math.min(10, saved.extra!)) : 0));
          setDrink(typeof saved.drink === "string" && drinksByCapacity[table.capacity].includes(saved.drink) ? saved.drink : drinksByCapacity[table.capacity][0]);
          setFood(foodChoices.some((option) => option.id === saved.food) ? saved.food! : defaultFood);
          if (new URLSearchParams(window.location.search).get("resume") === "1") setReview(true);
        }
      }
    } catch { /* Storage can be unavailable in private browsers. */ }
    setReady(true);
  }, []);
  useEffect(() => {
    let active = true;
    const keys = [...galleryImages.map((image) => image.key), "switch-nye-poster.webp", "switch-performer-poster.webp"];
    Promise.all(keys.map(async (key) => {
      const response = await fetch(`/switch-arena-assets/${key}.b64`);
      if (!response.ok) throw new Error(`Could not load ${key}`);
      const base64 = (await response.text()).trim();
      return [key, `data:image/webp;base64,${base64}`] as const;
    })).then((entries) => {
      if (active) setAssetSources(Object.fromEntries(entries));
    }).catch(() => { /* Keep the layout art and text brand available if photos fail to load. */ });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!user) return;
    setCustomerName((current) => current || user.name || "");
    setPhone((current) => current || user.phone || "");
  }, [user]);
  useEffect(() => {
    if (!ready) return;
    try {
      if (selectedId) sessionStorage.setItem(storageKey, JSON.stringify({ id: selectedId, seats, extra, drink, food } satisfies SavedSelection));
      else sessionStorage.removeItem(storageKey);
    } catch { /* Selection remains available in this page. */ }
  }, [ready, selectedId, seats, extra, drink, food]);
  useEffect(() => {
    if (!review && galleryImage === null) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setReview(false); setGalleryImage(null); }
      if (galleryImage !== null && e.key === "ArrowRight") setGalleryImage((i) => i === null ? 0 : (i + 1) % galleryImages.length);
      if (galleryImage !== null && e.key === "ArrowLeft") setGalleryImage((i) => i === null ? 0 : (i + galleryImages.length - 1) % galleryImages.length);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [review, galleryImage]);

  useEffect(() => {
    if (!bookingHoldExpiresAt) { setHoldSecondsLeft(null); return; }
    const update = () => setHoldSecondsLeft(Math.max(0, Math.ceil((bookingHoldExpiresAt - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [bookingHoldExpiresAt]);

  function choose(table: Table) {
    if (table.id === selectedId) return;
    setSelectedId(table.id); setSeats(allSeats(table.capacity)); setExtra(0); setDrink(drinksByCapacity[table.capacity][0]); setFood(defaultFood); setBookingRef(null); setBookingHoldExpiresAt(null); setPaidTicket(null); setBookingError("");
  }
  function login() {
    try { sessionStorage.setItem(storageKey, JSON.stringify({ id: selectedId, seats, extra, drink, food } satisfies SavedSelection)); } catch { return; }
    router.push("/auth?redirect=" + encodeURIComponent("/switch-arena-tables?resume=1"));
  }
  async function verifySwitchPayment(payment: PaymentProof, token: string, api = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000") {
    setBookingLoading(true); setBookingError("");
    try {
      const verified = await fetch(`${api}/api/switch-arena/bookings/verify-payment`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(payment) });
      const settled = await verified.json();
      if (!verified.ok || !settled.success) throw new Error(settled.message || "Payment confirmation is still processing. Do not pay again; retry verification shortly.");
      setPaidTicket(settled.data);
      setConfirmedTickets((current) => current.some((ticket) => ticket.bookingRef === settled.data.bookingRef) ? current : [...current, settled.data]);
      setPaymentProof(null);
    } catch (error) { setBookingError(error instanceof Error ? error.message : "Payment confirmation is still processing. Do not pay again."); }
    finally { setBookingLoading(false); }
  }
  async function submitBooking() {
    if (!selected || !customerName.trim() || !phone.trim()) { setBookingError("Enter the booking name and phone number to continue."); return; }
    setBookingLoading(true); setBookingError(""); setPaidTicket(null); setPaymentProof(null);
    try {
      const token = localStorage.getItem("token");
      const api = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
      const response = await fetch(`${api}/api/switch-arena/bookings`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ tableId: selected.id, customerName: customerName.trim(), phone: phone.trim(), drink, food, preferredSeats: seats, extraGuests: selected.capacity === 2 ? 0 : extra }) });
      const result = await response.json();
      if (!response.ok || !result.success) {
        if (response.status === 409 && result.data?.holdExpiresAt) {
          setBookingHoldExpiresAt(new Date(result.data.holdExpiresAt).getTime());
        }
        throw new Error(result.message || "Could not start table payment.");
      }
      setBookingRef(result.data.bookingRef);
      setBookingHoldExpiresAt(result.data.holdExpiresAt ? new Date(result.data.holdExpiresAt).getTime() : Date.now() + 5 * 60 * 1000);
      if (!(await loadRazorpay())) throw new Error("Payment checkout could not load. Please try again.");
      const paymentCompleted = { value: false };
      const checkout = new (getRazorpay()!)({
        key: result.data.key, amount: result.data.amount, currency: result.data.currency,
        name: "AHIBI · Switch Arena", description: result.data.description, order_id: result.data.orderId,
        prefill: result.data.prefill, theme: { color: "#6f3aa6" },
        modal: { ondismiss: () => { if (!paymentCompleted.value) setBookingError("Payment window closed."); } },
        handler: async (payment: PaymentProof) => {
          paymentCompleted.value = true;
          setPaymentProof(payment);
          await verifySwitchPayment(payment, token, api);
        },
      });
      checkout.on("payment.failed", (failure: { error?: { description?: string } }) => setBookingError(failure.error?.description || "Payment did not complete. You can try again."));
      checkout.open();
    } catch (error) { setBookingError(error instanceof Error ? error.message : "Could not start table payment."); }
    finally { setBookingLoading(false); }
  }
  async function downloadTicket(ticketRef?: string) {
    const ref = ticketRef || paidTicket?.bookingRef || bookingRef;
    if (!ref) return;
    const token = localStorage.getItem("token");
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"}/api/switch-arena/bookings/${encodeURIComponent(ref)}/ticket`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) { setBookingError("Ticket download failed. Please refresh and try again."); return; }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `switch-arena-${ref}-ticket.pdf`; anchor.click();
    URL.revokeObjectURL(url);
  }
  function remove() {
    setSelectedId(null); setSeats([]); setExtra(0); setDrink(""); setFood(defaultFood); setBookingRef(null); setBookingError("");
  }
  function startAnotherTable() {
    setSelectedId(null); setSeats([]); setExtra(0); setDrink(""); setFood(defaultFood);
    setBookingRef(null); setBookingHoldExpiresAt(null); setPaidTicket(null); setPaymentProof(null); setBookingError(""); setReview(false);
    document.getElementById("switch-tables")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return <main className={styles.page}>
    <header className={styles.header}>
      <div className={styles.brand}>
        <a className={styles.ahibiBrand} href="/" aria-label="Ahibi home"><Image src="/images/LogoB.png" alt="Ahibi" width={180} height={54} priority /></a>
      </div>
      <div className={styles.preview}><i /> Tables by reservation</div>
    </header>
    <section className={styles.hero}>
      <div className={styles.heroWatermark} aria-hidden="true"><Image src="/switch-arena/switch-logo.svg" alt="" width={420} height={630} unoptimized priority /></div>
      <div className={styles.confetti} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--i": i } as CSSProperties} />)}</div>
      <div className={styles.heroInner}>
        <div><p className={styles.eyebrow}>SWITCH ARENA · NEW YEAR’S EVE</p>
          <h1>Make it a night to remember.</h1>
          <p>Celebrate 31 December with The Afterparty Band. Doors open for a table-only night at Old Hill Star Cinema, Dimapur.</p>
          <div className={styles.eventFacts}><span><b>7 PM</b> show starts</span><span><b>1 AM</b> venue closes</span><span><b>No walk-ins</b> advance table booking</span></div>
          <a href="#switch-tables" className={styles.heroCta}>Choose your table <ChevronRight size={17} /></a>
        </div>
        <div className={styles.host}>
          <div key={guide} className={styles.portrait} style={{ backgroundPosition: guide === "chef" ? "0% 25%" : guide === "waiter" ? "50% 25%" : "100% 25%" }} />
          <div><strong>{host.name} <small>· {host.role}</small></strong><p aria-live="polite">{host.message}</p>
            <div className={styles.guideTabs} aria-label="Choose a guide">{guides.map((g) => <button type="button" key={g.id} aria-pressed={guide === g.id} onClick={() => setGuide(g.id)}>{g.role}</button>)}</div>
          </div>
        </div>
      </div>
      <section className={styles.posterShowcase} aria-label="Switch Arena New Year's Eve posters">
        <figure className={styles.posterFeature}><div className={styles.posterImage}>{assetSources["switch-nye-poster.webp"] && <Image src={assetSources["switch-nye-poster.webp"]} alt="The Afterparty Band at Switch Music Arena, New Year's Eve 31st Night" fill unoptimized sizes="(max-width: 700px) 75vw, 420px" />}</div><figcaption><strong>The Afterparty Band</strong><span>New Year’s Eve · 31st Night</span></figcaption></figure>
        <figure className={styles.posterFeature}><div className={styles.posterImage}>{assetSources["switch-performer-poster.webp"] && <Image src={assetSources["switch-performer-poster.webp"]} alt="Switch Music Arena New Year's Eve live performer poster" fill unoptimized sizes="(max-width: 700px) 75vw, 360px" />}</div><figcaption><strong>Live at Switch Music Arena</strong><span>31 December · Show starts 7 PM</span></figcaption></figure>
        <div className={styles.posterAction}><p className={styles.eyebrow}>NEW YEAR’S EVE · 31 DECEMBER 2026</p><h2>One night. Two big reasons to celebrate.</h2><p>The Afterparty Band live at Old Hill Star Cinema, Dimapur. Venue closes at 1 AM. Table bookings only; no walk-ins.</p><a href="#switch-tables" className={styles.heroCta}>Reserve your table <ChevronRight size={17} /></a></div>
      </section>
      <div className={styles.perks}><span>Included with every table</span><b>Fruit salad</b><i /> <b>Peanut fry</b><em>On the house</em></div>
    </section>

    <section className={styles.gallerySection} aria-labelledby="gallery-title">
      <div className={styles.galleryHeading}><div><p className={styles.eyebrow}>INSIDE SWITCH ARENA</p><h2 id="gallery-title">Take a look around</h2></div><span>Venue photos</span></div>
      <div className={styles.galleryTrack}>{galleryImages.map((photo, i) => <button type="button" className={styles.galleryTile} key={photo.key} onClick={() => setGalleryImage(i)} aria-label={`Open venue photo ${i + 1}`}>
        <Image src={assetSources[photo.key] || "/switch-arena/switch-floor-demo.png"} alt={photo.alt} fill unoptimized sizes="(max-width: 600px) 75vw, (max-width: 1000px) 40vw, 25vw" />
        <span>SWITCH ARENA</span>
      </button>)}</div>
    </section>

    <div className={styles.workspace} id="switch-tables">
      <section className={styles.planner} aria-labelledby="floor-title">
        <div className={styles.heading}><div><p className={styles.eyebrow}>STEP 01</p><h2 id="floor-title">Choose your table</h2></div>
          <div className={styles.mode}>{(["map", "list"] as const).map((m) => <button type="button" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{m === "map" ? "Floor plan" : "Table list"}</button>)}</div>
        </div>
        <div className={styles.tableTypes} aria-label="Choose a table type">{tableOptions.map((option) => {
          const count = tables.filter((table) => table.zone === option.zone && table.capacity === option.capacity).length;
          const location = zones.find((item) => item.id === option.zone)?.name || "";
          return <button type="button" key={option.key} aria-pressed={tableOptionKey === option.key} onClick={() => { setTableOptionKey(option.key); setZoom(1); }}>
            <strong>{option.name}</strong><small>{location} · {count} {count === 1 ? "table" : "tables"}</small>
          </button>;
        })}</div>
        <div className={styles.mapPanel}>
          <div className={styles.mapHeader}><div><strong>{zones.find((z) => z.id === zone)?.name}</strong><small>{visible.length} {visible.length === 1 ? "table" : "tables"} available · {selectedOption.name}</small></div>
            {mode === "map" && <div className={styles.zoom}>
              <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom - .25))}><ZoomOut size={16} /></button>
              <span>{Math.round(zoom * 100)}%</span>
              <button type="button" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom(Math.min(2, zoom + .25))}><ZoomIn size={16} /></button>
            </div>}
          </div>
          {mode === "map" ? <>
            <div className={styles.mapScroll} key={zone}>
              <div className={styles.floorImage} style={{ width: `max(${zoom * 630}px, ${zoom * 100}%)` }}>
                <Image src="/switch-arena/switch-floor-demo.png" alt="Illustrative Switch Arena seating plan" fill sizes="(max-width: 900px) 630px, 1000px" className={styles.floorBackdrop} />
                <div className={styles.floorScrim} />
                <span className={styles.mapBadge}>{zone === "main" ? "Main floor" : zone === "gallery" ? "Gallery" : "VIP · First floor"} · tap a table</span>
                {visible.map((t, i) => <button type="button" key={t.id} className={`${styles.pin} ${selectedId === t.id ? styles.activePin : ""}`}
                  style={position(i, zone)} aria-pressed={selectedId === t.id} aria-label={`${t.id}, ${t.label}, ${money(t.price)}`} onClick={() => choose(t)}>
                  <TableDrawing table={t} selected={selectedId === t.id} /><span>{t.id}</span><small>{money(t.price)}</small>
                </button>)}
              </div>
            </div>
            <p className={styles.hint}>Tap a table to select it. Swipe to explore on smaller screens.</p>
          </> : <div className={styles.list}>{visible.map((t) => <button type="button" key={t.id} aria-pressed={selectedId === t.id} onClick={() => choose(t)}>
            <TableDrawing table={t} selected={selectedId === t.id} /><span><strong>{t.id}</strong><small>{t.label}</small><b>{money(t.price)}</b></span>
          </button>)}</div>}
          <p className={styles.disclaimer}><Info size={15} /> Map locations are illustrative. Table counts and seating are based on the organiser's supplied plan; final live availability is subject to confirmation.</p>
        </div>
        <div className={styles.priceGuide}><div><strong>Table packages</strong><small>Package price is for the full table</small></div>
          {[2, 4, 6, 8, 10].map((capacity) => <span key={capacity}><b>{capacity} seats</b><strong>{money(priceByCapacity[capacity])}</strong></span>)}
        </div>
      </section>

      <aside className={styles.summary} id="switch-selection">
        <p className={styles.eyebrow}>STEP 02</p><h2>Your reservation</h2>
        {selected ? <>
          <div className={styles.selectedCard}><TableDrawing table={selected} selected /><div><small>{zones.find((z) => z.id === selected.zone)?.name}</small><strong>{selected.id}</strong><span>{selected.label}</span></div>
            <button type="button" aria-label="Remove table" onClick={remove}><X size={16} /></button></div>
          <div className={styles.packageSummary}><strong>{money(selected.price)} table package includes</strong><span>One drink option and one food choice</span><span>Fruit salad &amp; peanut fry on the house</span></div>
          <p className={styles.multiBookingNote}>Booking another table for a friend? Reserve and pay for each table separately. Each table gets its own QR ticket.</p>
          <div className={styles.seats}><div className={styles.seatsHeading}><strong>Preferred seats</strong><button type="button" className={styles.clearSeats} disabled={seats.length === 0} onClick={() => setSeats([])}>Clear selection</button></div><small>{seats.length ? "Tap a seat to add or remove it. The table is booked as a unit." : "No seat preference · all seats remain available to your group."}</small>
            <div>{allSeats(selected.capacity).map((n) => <button type="button" key={n} aria-label={`Seat ${n}`} aria-pressed={seats.includes(n)}
              onClick={() => setSeats((s) => s.includes(n) ? s.filter((v) => v !== n) : [...s, n].sort((a, b) => a - b))}>{n}</button>)}</div>
          </div>
          <fieldset className={styles.packageChoice}><legend>Choose one drink package</legend><small>Pick the included bottle option for your {money(selected.price)} table</small>
            <div>{drinkOptions.map((option) => <label key={option} className={drink === option ? styles.choiceActive : ""}><input type="radio" name="switch-drinks" value={option} checked={drink === option} onChange={() => setDrink(option)} /><span>{option}</span></label>)}</div>
          </fieldset>
          <fieldset className={styles.packageChoice}><legend>Choose one food item</legend><small>Included in your table package</small>
            <div className={styles.foodOptions}>{foodChoices.map((option) => <label key={option.id} className={food === option.id ? styles.choiceActive : ""}><input type="radio" name="switch-food" value={option.id} checked={food === option.id} onChange={() => setFood(option.id)} /><span>{option.label}<small>{option.type}</small></span></label>)}</div>
          </fieldset>
          {selected.capacity === 2
            ? <div className={styles.venueExtraNote}><strong>Bringing an extra guest last minute?</strong><span>If the venue has space, it’s ₹2,000 per person, payable at the venue.</span></div>
            : <div className={styles.extra}><div><strong>Extra guests</strong><small>{money(2000)} each, subject to availability</small></div><div className={styles.stepper}><button type="button" disabled={extra === 0} onClick={() => setExtra(extra - 1)} aria-label="Remove extra guest"><Minus size={15} /></button><span aria-live="polite">{extra}</span><button type="button" disabled={extra >= 10} onClick={() => setExtra(extra + 1)} aria-label="Add extra guest"><Plus size={15} /></button></div></div>}
          <div className={styles.cost}><div><span>Table package</span><strong>{money(selected.price)}</strong></div><div><span>Extra guests x {extra}</span><strong>{money(extra * 2000)}</strong></div><div className={styles.total}><span>Total preview</span><strong>{money(selected.price + extra * 2000)}</strong></div></div>
          <button type="button" className={styles.primary} onClick={() => { setReview(true); setBookingRef(null); setBookingError(""); }}>Review reservation <Check size={17} /></button>
        </> : <div className={styles.empty}><Armchair size={30} /><strong>No table selected</strong><span>Tap a table on the plan or choose one from the list.</span></div>}
        {confirmedTickets.length > 0 && <div className={styles.bookedTickets}><strong>Booked tables</strong>{confirmedTickets.map((ticket) => <div key={ticket.bookingRef}><span>{ticket.ticketType} · {ticket.bookingRef}</span><button type="button" onClick={() => void downloadTicket(ticket.bookingRef)}>Download ticket</button></div>)}</div>}
        <p className={styles.notice}><Users size={16} /> Table reservations are strictly for booking customers. No walk-ins.</p>
        <p className={styles.hint}>All package selections and table availability are subject to organiser confirmation.</p>
      </aside>
    </div>
    {selected && <div className={styles.mobileBar}><button type="button" onClick={() => document.getElementById("switch-selection")?.scrollIntoView({ behavior: "smooth" })}>{selected.id} · {money(selected.price)}</button>
      <button type="button" className={styles.primary} onClick={() => { setReview(true); setBookingRef(null); setBookingError(""); }}>Review reservation</button></div>}
    {review && selected && <div className={styles.overlay} onClick={() => setReview(false)}>
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="review-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className={styles.close} onClick={() => setReview(false)} aria-label="Close review" autoFocus><X size={20} /></button>
        <p className={styles.eyebrow}>RESERVATION REVIEW</p><h2 id="review-title">{paidTicket ? "Your ticket is ready" : bookingRef ? "Complete your payment" : "Review your table"}</h2>
        <div className={styles.selectedCard}><TableDrawing table={selected} selected /><div><strong>{selected.id}</strong><span>{selected.label}</span><small>{zones.find((z) => z.id === selected.zone)?.name}</small></div></div>
        <div className={styles.reviewDetails}><p><span>Preferred seats</span><strong>{seats.join(", ") || "No preference"}</strong></p><p><span>Included drinks</span><strong>{drink}</strong></p><p><span>Food choice</span><strong>{foodChoices.find((option) => option.id === food)?.label}</strong></p><p><span>On the house</span><strong>Fruit salad &amp; peanut fry</strong></p></div>
        <div className={styles.cost}><div><span>Table package</span><strong>{money(selected.price)}</strong></div>{selected.capacity !== 2 && <div><span>Extra guests x {extra}</span><strong>{money(extra * 2000)}</strong></div>}<div className={styles.total}><span>Package total</span><strong>{money(selected.price + (selected.capacity === 2 ? 0 : extra * 2000))}</strong></div></div>
        {paidTicket ? <div className={styles.bookingSuccess}><Check size={19} /><div><strong>Payment confirmed · ticket ready</strong><span>{paidTicket.ticketType} · Thursday, 31 December 2026 · Ref {paidTicket.bookingRef}</span><img src={paidTicket.qrCode} alt="QR code for Switch Arena table ticket" width={220} height={220} style={{ display: "block", margin: "16px auto", borderRadius: 12 }} /><button type="button" className={styles.primary} onClick={() => void downloadTicket(paidTicket.bookingRef)}>Download table ticket</button><button type="button" className={styles.secondaryAction} onClick={startAnotherTable}>Book another table <ChevronRight size={16} /></button></div></div> : paymentProof ? <div className={styles.bookingSuccess}><Check size={19} /><div><strong>Payment received · preparing your ticket</strong><span>Please retry verification if the ticket does not appear. Do not make another payment.</span><button type="button" className={styles.primary} disabled={bookingLoading} onClick={() => { const token = localStorage.getItem("token"); if (token) void verifySwitchPayment(paymentProof, token); }}>{bookingLoading ? "Checking payment…" : "Retry payment verification"}</button></div></div> : bookingRef && !bookingError ? <div className={styles.bookingSuccess}><Check size={19} /><div><strong>Payment checkout is open</strong><span>Complete Razorpay payment to generate your QR ticket. Reference {bookingRef}.</span>{holdSecondsLeft !== null && <span>{holdSecondsLeft > 0 ? `Table held for ${Math.floor(holdSecondsLeft / 60)}:${String(holdSecondsLeft % 60).padStart(2, "0")}.` : "The 5-minute table hold has ended. Check availability before starting again."}</span>}</div></div>
          : bookingRef && bookingError ? <div><p className={styles.bookingError} role="alert">{bookingError === "Payment window closed." ? (holdSecondsLeft === 0 ? "Your 5-minute table hold has ended. Check availability and start checkout again." : `Payment window closed. Your table is held for ${Math.floor((holdSecondsLeft ?? 300) / 60)}:${String((holdSecondsLeft ?? 300) % 60).padStart(2, "0")} more.`) : bookingError}</p><button type="button" className={styles.primary} disabled={bookingLoading} onClick={submitBooking}>{bookingLoading ? "Reopening checkout…" : holdSecondsLeft === 0 ? "Check availability & try again" : "Retry payment"} <ChevronRight size={17} /></button></div>
          : loading ? <p className={styles.hint}>Checking sign-in.</p>
          : !isAuthenticated ? <><p className={styles.hint}>Sign in to continue. Your table and package choices will be saved and restored here.</p><button type="button" className={styles.primary} onClick={login}><LogIn size={17} /> Sign in to continue</button></>
          : <><div className={styles.contactFields}><label>Booking under the name of<input value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={100} autoComplete="name" /></label><label>Phone number<input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={18} autoComplete="tel" /></label></div>
            {bookingError && <p className={styles.bookingError} role="alert">{bookingError}{holdSecondsLeft !== null && (holdSecondsLeft > 0 ? ` You can retry in ${Math.floor(holdSecondsLeft / 60)}:${String(holdSecondsLeft % 60).padStart(2, "0")}.` : " You can check availability again now.")}</p>}{!bookingRef && <><p className={styles.hint}>Razorpay will collect the table package payment. A QR ticket is generated after the payment is captured.</p>
            <button type="button" className={styles.primary} disabled={bookingLoading || (holdSecondsLeft !== null && holdSecondsLeft > 0)} onClick={() => setHoldNoticeOpen(true)}>{bookingLoading ? "Starting secure checkout…" : holdSecondsLeft !== null && holdSecondsLeft > 0 ? `Table held · retry in ${Math.floor(holdSecondsLeft / 60)}:${String(holdSecondsLeft % 60).padStart(2, "0")}` : "Pay and get ticket"} <ChevronRight size={17} /></button></>}</>}
      </section>
      {holdNoticeOpen && <div className={styles.holdNoticeOverlay} onClick={() => setHoldNoticeOpen(false)}>
        <div className={styles.holdNotice} role="alertdialog" aria-modal="true" aria-labelledby="hold-notice-title" aria-describedby="hold-notice-copy" onClick={(event) => event.stopPropagation()}>
          <span className={styles.holdNoticeIcon}><Info size={21} /></span>
          <p className={styles.eyebrow}>BEFORE PAYMENT</p>
          <h2 id="hold-notice-title">Your table will be held for 5 minutes</h2>
          <p id="hold-notice-copy">When you continue, the table is reserved while you complete payment. If payment is not completed, the table stays held until the 5-minute timer ends, then it is released so you can try again.</p>
          <div className={styles.holdNoticeActions}>
            <button type="button" className={styles.holdNoticeBack} onClick={() => setHoldNoticeOpen(false)}>Go back</button>
            <button type="button" className={styles.primary} onClick={() => { setHoldNoticeOpen(false); void submitBooking(); }}>Continue to payment <ChevronRight size={17} /></button>
          </div>
        </div>
      </div>}
    </div>}
    {galleryImage !== null && <div className={styles.lightbox} role="dialog" aria-modal="true" aria-label="Switch Arena venue gallery" onClick={() => setGalleryImage(null)}>
      <button type="button" className={styles.lightboxClose} onClick={() => setGalleryImage(null)} aria-label="Close gallery"><X size={22} /></button>
      <button type="button" className={styles.galleryArrow} onClick={(event) => { event.stopPropagation(); setGalleryImage((i) => i === null ? 0 : (i + galleryImages.length - 1) % galleryImages.length); }} aria-label="Previous photo"><ChevronLeft size={24} /></button>
      <div className={styles.lightboxImage} onClick={(event) => event.stopPropagation()}><Image src={assetSources[galleryImages[galleryImage].key] || "/switch-arena/switch-floor-demo.png"} alt={galleryImages[galleryImage].alt} fill unoptimized sizes="92vw" /></div>
      <button type="button" className={styles.galleryArrow} onClick={(event) => { event.stopPropagation(); setGalleryImage((i) => i === null ? 0 : (i + 1) % galleryImages.length); }} aria-label="Next photo"><ChevronRight size={24} /></button>
      <span className={styles.galleryCount}>{galleryImage + 1} / {galleryImages.length}</span>
    </div>}
  </main>;
}

