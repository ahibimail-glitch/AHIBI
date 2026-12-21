"use client";

import { useEffect, useId, useState } from "react";
import type { CSSProperties } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Armchair, Check, Crown, Info, LogIn, Minus, Plus, Sparkles, Users, X, ZoomIn, ZoomOut } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import styles from "./SwitchArenaTables.module.css";

type Zone = "main" | "gallery" | "vip";
type Table = { id: string; capacity: number; zone: Zone; label: string };
type Guide = "manager" | "waiter" | "chef";
const zones: { id: Zone; name: string; detail: string }[] = [
  { id: "main", name: "Main floor", detail: "Standard tables" },
  { id: "gallery", name: "Gallery", detail: "Premium tables" },
  { id: "vip", name: "VIP · First floor", detail: "VIP tables" },
];
function makeTables(zone: Zone, capacity: number, count: number, prefix: string, label: string): Table[] {
  return Array.from({ length: count }, (_, i) => ({ id: prefix + String(i + 1).padStart(2, "0"), capacity, zone, label }));
}
const tables: Table[] = [
  ...makeTables("main", 4, 17, "M4-", "Table for 4"),
  ...makeTables("main", 8, 5, "M8-", "Table for 8"),
  ...makeTables("main", 2, 6, "M2-", "Table for 2"),
  ...makeTables("gallery", 4, 2, "G4-", "Premium table for 4"),
  ...makeTables("gallery", 6, 1, "G6-", "Premium table for 6"),
  ...makeTables("vip", 10, 4, "V10-", "VIP table for 10"),
];
const guides: { id: Guide; name: string; role: string; message: string }[] = [
  { id: "manager", name: "Alex", role: "Venue manager", message: "Welcome to Switch Arena! Let me help you find the right table for your group." },
  { id: "waiter", name: "Maya", role: "Guest host", message: "Tap a table on the floor plan or use the list. You can adjust your preferred seats next." },
  { id: "chef", name: "Dev", role: "Chef", message: "Extra guests are ₹1,500 each, subject to availability. Table inclusions will be confirmed soon." },
];
const storageKey = "switch-arena-selection-v2";
const money = (n: number) => "₹" + n.toLocaleString("en-IN");
const allSeats = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

function TableDrawing({ table, selected = false }: { table: Table; selected?: boolean }) {
  const id = useId().replace(/:/g, "");
  return <svg viewBox="0 0 100 100" className={`${styles.drawing} ${selected ? styles.chosenDrawing : ""}`} aria-hidden="true">
    <defs><radialGradient id={id}><stop offset="0%" stopColor="#f6e1b3" /><stop offset="75%" stopColor="#bc8b4d" /><stop offset="100%" stopColor="#73502e" /></radialGradient></defs>
    {allSeats(table.capacity).map((seat) => {
      const a = (seat - 1) / table.capacity * Math.PI * 2 - Math.PI / 2;
      const x = 50 + Math.cos(a) * 38, y = 50 + Math.sin(a) * 38;
      return <rect key={seat} x={x - 7} y={y - 5} width="14" height="10" rx="4"
        transform={`rotate(${a * 180 / Math.PI + 90} ${x} ${y})`} className={styles.chair} />;
    })}
    <circle cx="50" cy="52" r="28" fill="#51361d" opacity=".35" />
    <circle cx="50" cy="49" r="27" fill={`url(#${id})`} stroke="#76532e" strokeWidth="2" />
    <text x="50" y="54" textAnchor="middle" className={styles.drawingNumber}>{table.capacity}</text>
  </svg>;
}

function position(index: number, zone: Zone) {
  if (zone === "main") return { left: `${18 + (index % 7) * 10.65}%`, top: `${33 + Math.floor(index / 7) * 15}%` };
  const cols = zone === "gallery" ? 3 : 4;
  return { left: `${50 + (index - (cols - 1) / 2) * 16}%`, top: "56%" };
}

export default function SwitchArenaTables() {
  const router = useRouter();
  const { isAuthenticated, loading } = useAuth({ redirectPath: null });
  const [zone, setZone] = useState<Zone>("main");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [seats, setSeats] = useState<number[]>([]);
  const [extra, setExtra] = useState(0);
  const [mode, setMode] = useState<"map" | "list">("map");
  const [guide, setGuide] = useState<Guide>("manager");
  const [zoom, setZoom] = useState(1);
  const [ready, setReady] = useState(false);
  const [review, setReview] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const selected = tables.find((t) => t.id === selectedId);
  const visible = tables.filter((t) => t.zone === zone);
  const host = guides.find((g) => g.id === guide)!;

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw);
        const table = tables.find((t) => t.id === saved.id);
        if (table) {
          setSelectedId(table.id);
          setZone(table.zone);
          const valid = Array.isArray(saved.seats) ? allSeats(table.capacity).filter((n) => saved.seats.includes(n)) : [];
          setSeats(valid.length ? valid : allSeats(table.capacity));
          setExtra(Number.isInteger(saved.extra) ? Math.max(0, Math.min(10, saved.extra)) : 0);
          if (new URLSearchParams(window.location.search).get("resume") === "1") setReview(true);
        }
      }
    } catch { /* Storage can be unavailable in private browsers. */ }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      if (selectedId) sessionStorage.setItem(storageKey, JSON.stringify({ id: selectedId, seats, extra }));
      else sessionStorage.removeItem(storageKey);
    } catch { /* Selection remains available in this page. */ }
  }, [ready, selectedId, seats, extra]);
  useEffect(() => {
    if (!review) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setReview(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [review]);

  function choose(table: Table) {
    if (table.id === selectedId) return;
    setSelectedId(table.id); setSeats(allSeats(table.capacity)); setExtra(0); setConfirmed(false);
  }
  function login() {
    try { sessionStorage.setItem(storageKey, JSON.stringify({ id: selectedId, seats, extra })); } catch { return; }
    router.push("/auth?redirect=" + encodeURIComponent("/switch-arena-tables?resume=1"));
  }
  function remove() {
    setSelectedId(null); setSeats([]); setExtra(0); setConfirmed(false);
  }

  return <main className={styles.page}>
    <header className={styles.header}>
      <div className={styles.brand}><span><Sparkles size={19} /></span> SWITCH <b>ARENA</b></div>
      <div className={styles.preview}><i /> Review preview</div>
    </header>
    <section className={styles.hero}>
      <div className={styles.confetti} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--i": i } as CSSProperties} />)}</div>
      <div className={styles.heroInner}>
        <div><p className={styles.eyebrow}>SWITCH ARENA · TABLE EXPERIENCE</p>
          <h1>Find your celebration spot.</h1>
          <p>Pick a table on the floor plan, choose your seats and review in a few taps.</p>
        </div>
        <div className={styles.host}>
          <div key={guide} className={styles.portrait} style={{ backgroundPosition: guide === "chef" ? "0% 25%" : guide === "waiter" ? "50% 25%" : "100% 25%" }} />
          <div><strong>{host.name} <small>· {host.role}</small></strong><p aria-live="polite">{host.message}</p>
            <div className={styles.guideTabs} aria-label="Choose a guide">{guides.map((g) => <button type="button" key={g.id} aria-pressed={guide === g.id} onClick={() => setGuide(g.id)}>{g.role}</button>)}</div>
          </div>
        </div>
      </div>
    </section>
    <div className={styles.workspace}>
      <section className={styles.planner} aria-labelledby="floor-title">
        <div className={styles.heading}><div><p className={styles.eyebrow}>STEP 01</p><h2 id="floor-title">Explore the floor</h2></div>
          <div className={styles.mode}>{(["map", "list"] as const).map((m) => <button type="button" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{m === "map" ? "Floor plan" : "Table list"}</button>)}</div>
        </div>
        <div className={styles.zones}>{zones.map((z) => <button type="button" key={z.id} aria-pressed={zone === z.id} onClick={() => { setZone(z.id); setZoom(1); }}>
          {z.id === "vip" ? <Crown size={18} /> : <Armchair size={18} />}<span>{z.name}<small>{z.detail}</small></span>
        </button>)}</div>
        <div className={styles.mapPanel}>
          <div className={styles.mapHeader}><div><strong>{zones.find((z) => z.id === zone)?.name}</strong><small>{visible.length} tables in demo</small></div>
            {mode === "map" && <div className={styles.zoom}>
              <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom - .25))}><ZoomOut size={16} /></button>
              <span>{Math.round(zoom * 100)}%</span>
              <button type="button" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom(Math.min(2, zoom + .25))}><ZoomIn size={16} /></button>
            </div>}
          </div>
          {mode === "map" ? <>
            <div className={styles.mapScroll} key={zone}>
              <div className={styles.floorImage} style={{ width: `max(${zoom * 630}px, ${zoom * 100}%)` }}>
                <Image src="/switch-arena/switch-floor-demo.png" alt="" fill sizes="(max-width: 900px) 630px, 1000px" className={styles.floorBackdrop} />
                <span className={styles.mapBadge}>{zone === "main" ? "Main floor" : zone === "gallery" ? "Gallery · Demo" : "First floor · Demo"}</span>
                {visible.map((t, i) => <button type="button" key={t.id} className={`${styles.pin} ${selectedId === t.id ? styles.activePin : ""}`}
                  style={position(i, zone)} aria-pressed={selectedId === t.id} aria-label={`${t.id}, ${t.label}`} onClick={() => choose(t)}>
                  <TableDrawing table={t} selected={selectedId === t.id} /><span>{t.id}</span>
                </button>)}
              </div>
            </div>
            <p className={styles.hint}>Tap a table to select it. Swipe to explore on smaller screens.</p>
          </> : <div className={styles.list}>{visible.map((t) => <button type="button" key={t.id} aria-pressed={selectedId === t.id} onClick={() => choose(t)}>
            <TableDrawing table={t} selected={selectedId === t.id} /><span><strong>{t.id}</strong><small>{t.label}</small></span>
          </button>)}</div>}
          {zone === "vip" && <p className={styles.hint}>VIP table for 8 is awaiting quantity confirmation.</p>}
          <p className={styles.disclaimer}><Info size={15} /> Illustrative venue render and table positions. Actual layout and availability await venue confirmation.</p>
        </div>
      </section>
      <aside className={styles.summary} id="switch-selection">
        <p className={styles.eyebrow}>STEP 02</p><h2>Your selection</h2>
        {selected ? <>
          <div className={styles.selectedCard}><TableDrawing table={selected} selected /><div><small>{zones.find((z) => z.id === selected.zone)?.name}</small><strong>{selected.id}</strong><span>{selected.label}</span></div>
            <button type="button" aria-label="Remove table" onClick={remove}><X size={16} /></button></div>
          <div className={styles.seats}><strong>Preferred seats</strong><small>Tap to adjust. The table is booked as a unit.</small>
            <div>{allSeats(selected.capacity).map((n) => <button type="button" key={n} aria-label={`Seat ${n}`} aria-pressed={seats.includes(n)}
              disabled={seats.length === 1 && seats.includes(n)} onClick={() => setSeats((s) => s.includes(n) ? s.filter((v) => v !== n) : [...s, n].sort((a, b) => a - b))}>{n}</button>)}</div>
          </div>
          <div className={styles.extra}><div><strong>Extra guests</strong><small>₹1,500 each, subject to availability</small></div>
            <div className={styles.stepper}><button type="button" disabled={extra === 0} onClick={() => setExtra(extra - 1)} aria-label="Remove extra guest"><Minus size={15} /></button>
              <span aria-live="polite">{extra}</span><button type="button" disabled={extra >= 10} onClick={() => setExtra(extra + 1)} aria-label="Add extra guest"><Plus size={15} /></button></div></div>
          <div className={styles.cost}><div><span>Table price</span><strong>Pending</strong></div><div><span>Extra guests × {extra}</span><strong>{money(extra * 1500)}</strong></div></div>
          <button type="button" className={styles.primary} onClick={() => { setReview(true); setConfirmed(false); }}>Review selection <Check size={17} /></button>
        </> : <div className={styles.empty}><Armchair size={30} /><strong>No table selected</strong><span>Tap any table on the plan or choose one from the list.</span></div>}
        <p className={styles.notice}><Users size={16} /> Booking customers only. No walk-ins.</p>
        <p className={styles.hint}>Preview only. Final pricing and inclusions are pending.</p>
      </aside>
    </div>
    {selected && <div className={styles.mobileBar}><button type="button" onClick={() => document.getElementById("switch-selection")?.scrollIntoView({ behavior: "smooth" })}>{selected.id} · Details</button>
      <button type="button" className={styles.primary} onClick={() => { setReview(true); setConfirmed(false); }}>Review selection</button></div>}
    {review && selected && <div className={styles.overlay} onClick={() => setReview(false)}>
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="review-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className={styles.close} onClick={() => setReview(false)} aria-label="Close review" autoFocus><X size={20} /></button>
        <p className={styles.eyebrow}>BOOKING PREVIEW</p><h2 id="review-title">{confirmed ? "Selection ready" : "Review your table"}</h2>
        <div className={styles.selectedCard}><TableDrawing table={selected} selected /><div><strong>{selected.id}</strong><span>{selected.label}</span><small>{zones.find((z) => z.id === selected.zone)?.name}</small></div></div>
        <p className={styles.hint}>Preferred seats · {seats.join(", ")}</p>
        <div className={styles.cost}><div><span>Extra guests × {extra}</span><strong>{money(extra * 1500)}</strong></div><div><span>Table price</span><strong>Pending</strong></div></div>
        {confirmed ? <p className={styles.notice}><Check size={17} /> Preview confirmed. No reservation or payment was made.</p>
          : loading ? <p className={styles.hint}>Checking sign-in…</p>
          : !isAuthenticated ? <><p className={styles.hint}>Sign in to continue. Your selection will be saved and restored here.</p>
            <button type="button" className={styles.primary} onClick={login}><LogIn size={17} /> Sign in to continue</button></>
          : <><p className={styles.hint}>Signed in. Live reservations will open after pricing and availability are confirmed.</p>
            <button type="button" className={styles.primary} onClick={() => setConfirmed(true)}>Confirm preview <Check size={17} /></button></>}
      </section>
    </div>}
  </main>;
}
