"use client";

import { useEffect, useMemo, useState } from "react";
import { Armchair, Check, ChevronDown, Crown, Info, Minus, Plus, Sparkles, Users, X } from "lucide-react";
import styles from "./SwitchArenaTables.module.css";

type Zone = "main" | "gallery" | "vip";
type Table = { id: string; capacity: number; zone: Zone; label: string };

const zones: { id: Zone; name: string; detail: string }[] = [
  { id: "main", name: "Main floor", detail: "Standard tables" },
  { id: "gallery", name: "Gallery", detail: "Premium tables" },
  { id: "vip", name: "VIP · First floor", detail: "First-floor tables" },
];

function makeTables(zone: Zone, capacity: number, count: number, prefix: string, label: string): Table[] {
  return Array.from({ length: count }, (_, i) => ({
    id: prefix + String(i + 1).padStart(2, "0"), capacity, zone, label,
  }));
}

// Review inventory from the organiser. VIP table-for-eight quantity is still pending.
const tables: Table[] = [
  ...makeTables("main", 4, 17, "M4-", "Table for 4"),
  ...makeTables("main", 8, 5, "M8-", "Table for 8"),
  ...makeTables("main", 2, 6, "M2-", "Table for 2"),
  ...makeTables("gallery", 4, 2, "G4-", "Premium table for 4"),
  ...makeTables("gallery", 6, 1, "G6-", "Premium table for 6"),
  ...makeTables("vip", 10, 4, "V10-", "VIP table for 10"),
];

const money = (value: number) => "₹" + value.toLocaleString("en-IN");

function TableDrawing({ table, selected = false }: { table: Table; selected?: boolean }) {
  const count = table.capacity;
  return (
    <svg viewBox="0 0 100 100" className={styles.tableDrawing} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
        const x = 50 + Math.cos(angle) * 37;
        const y = 50 + Math.sin(angle) * 37;
        return <rect key={i} x={x - 6} y={y - 4} width="12" height="8" rx="3"
          transform={`rotate(${(angle * 180 / Math.PI) + 90} ${x} ${y})`} className={styles.chair} />;
      })}
      <circle cx="50" cy="50" r="27" className={styles.tableSurface} />
      <text x="50" y="47" textAnchor="middle" className={styles.tableNumber}>{count}</text>
      <text x="50" y="60" textAnchor="middle" className={styles.tableSeats}>{selected ? "SELECTED" : "SEATS"}</text>
    </svg>
  );
}

export default function SwitchArenaTables() {
  const [zone, setZone] = useState<Zone>("main");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [extra, setExtra] = useState(0);
  const [seats, setSeats] = useState<number[]>([]);
  const [mode, setMode] = useState<"map" | "list">("map");
  const [filter, setFilter] = useState<number | "all">("all");
  const [review, setReview] = useState(false);
  const [copied, setCopied] = useState(false);
  const selected = tables.find((table) => table.id === selectedId);
  const zoneTables = useMemo(() => tables.filter((table) => table.zone === zone), [zone]);
  const visible = zoneTables.filter((table) => filter === "all" || table.capacity === filter);
  const capacities = Array.from(new Set(zoneTables.map((table) => table.capacity))).sort((a, b) => a - b);

  useEffect(() => {
    if (!review) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setReview(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [review]);

  function chooseZone(next: Zone) {
    setZone(next);
    setFilter("all");
  }
  function chooseTable(table: Table) {
    setSelectedId(table.id);
    setExtra(0);
    setSeats(Array.from({ length: table.capacity }, (_, i) => i + 1));
    setCopied(false);
  }
  async function copyReview() {
    const summary = `Switch Arena — Table booking preview\n${selected?.id} · ${selected?.label}\n${zones.find((z) => z.id === selected?.zone)?.name}\nPreferred seats: ${seats.join(", ")}\nExtra guests: ${extra}\nExtra guest estimate: ${money(extra * 1500)}\nBase price pending confirmation. No reservation made.`;
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.brand}><span className={styles.brandIcon}><Sparkles size={19} /></span> SWITCH <span>ARENA</span></div>
        <span className={styles.preview}><span /> Review preview</span>
      </header>
      <section className={styles.hero}>
        <div className={styles.heroGlow} />
        <div className={styles.heroContent}>
          <p className={styles.eyebrow}>SWITCH ARENA · VIP EXPERIENCE</p>
          <h1>Choose your table.</h1>
          <p>Explore the floor, find your spot and build your table booking.</p>
          <div className={styles.heroTags}><span><Armchair size={15} /> Visual table selection</span><span><Users size={15} /> Groups & VIP</span></div>
        </div>
      </section>

      <div className={styles.workspace}>
        <section className={styles.planner} aria-labelledby="plan-title">
          <div className={styles.sectionHeader}>
            <div><p className={styles.eyebrow}>STEP 01</p><h2 id="plan-title">Explore the floor</h2></div>
            <div className={styles.mode} aria-label="Display mode">
              <button type="button" aria-pressed={mode === "map"} onClick={() => setMode("map")}>Floor map</button>
              <button type="button" aria-pressed={mode === "list"} onClick={() => setMode("list")}>List</button>
            </div>
          </div>
          <div className={styles.zones} aria-label="Choose a floor or area">
            {zones.map((z) => <button type="button" key={z.id} aria-pressed={zone === z.id} onClick={() => chooseZone(z.id)}>
              {z.id === "vip" ? <Crown size={17} /> : <Armchair size={17} />}
              <span>{z.name}<small>{z.detail}</small></span>
            </button>)}
          </div>
          <div className={styles.mapPanel}>
            <div className={styles.mapHeader}>
              <div><strong>{zones.find((z) => z.id === zone)?.name}</strong><small>{visible.length} tables shown</small></div>
              <label className={styles.filter}>Seats
                <select value={filter} onChange={(e) => setFilter(e.target.value === "all" ? "all" : Number(e.target.value))}>
                  <option value="all">All sizes</option>
                  {capacities.map((n) => <option key={n} value={n}>{n} seats</option>)}
                </select><ChevronDown size={14} />
              </label>
            </div>
            {mode === "map" && <div className={styles.stage}><span />{zone === "vip" ? "FIRST FLOOR" : "STAGE / VIEWING DIRECTION"}<span /></div>}
            <div className={mode === "map" ? styles.mapGrid : styles.listGrid}>
              {visible.map((table) => <button type="button" key={table.id}
                className={`${styles.tableButton} ${selectedId === table.id ? styles.selected : ""}`}
                aria-pressed={selectedId === table.id} aria-label={`${table.id}, ${table.label}`}
                onClick={() => chooseTable(table)}>
                <TableDrawing table={table} selected={selectedId === table.id} />
                <span className={styles.tableLabel}><strong>{table.id}</strong><small>{table.label}</small></span>
              </button>)}
            </div>
            {zone === "vip" && <p className={styles.pending}><Info size={15} /> VIP table for 8 is awaiting quantity confirmation.</p>}
            <div className={styles.legend}><span><i /> Selectable</span><span><i className={styles.legendSelected} /> Selected</span></div>
            <p className={styles.disclaimer}>Illustrative layout and table IDs for review. Actual placement and availability require venue confirmation.</p>
          </div>
        </section>

        <aside className={styles.summary} id="switch-selection" aria-labelledby="summary-title">
          <p className={styles.eyebrow}>STEP 02</p><h2 id="summary-title">Your selection</h2>
          {selected ? <>
            <div className={styles.selectedCard}>
              <TableDrawing table={selected} selected />
              <div><small>{zones.find((z) => z.id === selected.zone)?.name}</small><strong>{selected.id}</strong><span>{selected.label}</span></div>
              <button type="button" className={styles.remove} onClick={() => { setSelectedId(null); setExtra(0); }} aria-label="Remove selected table"><X size={16} /></button>
            </div>
            <div className={styles.seatPicker}>
              <strong>Preferred seats</strong>
              <small>Tap seats to adjust your seating preference. The table is booked as a unit.</small>
              <div className={styles.seatButtons}>
                {Array.from({ length: selected.capacity }, (_, i) => i + 1).map((seat) =>
                  <button type="button" key={seat} aria-pressed={seats.includes(seat)}
                    aria-label={`Seat ${seat}`} disabled={seats.length === 1 && seats.includes(seat)}
                    onClick={() => setSeats((current) => current.includes(seat)
                      ? current.filter((n) => n !== seat) : [...current, seat].sort((a, b) => a - b))}>{seat}</button>)}
              </div>
            </div>
            <div className={styles.extra}>
              <div><strong>Extra guests</strong><small>₹1,500 per person, subject to availability</small></div>
              <div className={styles.stepper}>
                <button type="button" disabled={extra === 0} onClick={() => setExtra(Math.max(0, extra - 1))} aria-label="Remove extra guest"><Minus size={15} /></button>
                <span aria-live="polite">{extra}</span>
                <button type="button" disabled={extra >= 10} onClick={() => setExtra(Math.min(10, extra + 1))} aria-label="Add extra guest"><Plus size={15} /></button>
              </div>
            </div>
            <div className={styles.cost}><div><span>Table price</span><strong>To be confirmed</strong></div>
              <div><span>Extra guests × {extra}</span><strong>{money(extra * 1500)}</strong></div>
            </div>
            <button type="button" className={styles.primary} onClick={() => { setReview(true); setCopied(false); }}>Review selection <Check size={17} /></button>
          </> : <div className={styles.empty}><Armchair size={32} /><strong>No table selected</strong><span>Choose a table on the floor map to see your selection here.</span></div>}
          <p className={styles.notice}><Info size={17} /> Booking customers only. No walk-ins. Table pricing and inclusions are pending.</p>
          <p className={styles.reviewNote}>Preview only. No payment or reservation is made.</p>
        </aside>
      </div>
      {selected && <div className={styles.mobileBar}>
        <button type="button" className={styles.mobileDetails} onClick={() => document.getElementById("switch-selection")?.scrollIntoView({ behavior: "smooth" })}>
          {selected.id} · Details
        </button>
        <button type="button" className={styles.primary} onClick={() => { setReview(true); setCopied(false); }}>Review selection</button>
      </div>}
      {review && selected && <div className={styles.overlay} onClick={() => setReview(false)}>
        <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="review-title" onClick={(e) => e.stopPropagation()}>
          <button type="button" className={styles.close} onClick={() => setReview(false)} aria-label="Close review" autoFocus><X size={20} /></button>
          <p className={styles.eyebrow}>BOOKING PREVIEW</p><h2 id="review-title">Review your table</h2>
          <div className={styles.dialogTable}><TableDrawing table={selected} selected /><div><strong>{selected.id} · {selected.label}</strong><span>{zones.find((z) => z.id === selected.zone)?.name}</span></div></div>
          <p className={styles.disclaimer}>Preferred seats · {seats.join(", ")}</p>
          <div className={styles.cost}><div><span>Extra guests</span><strong>{extra}</strong></div><div><span>Extra guest estimate</span><strong>{money(extra * 1500)}</strong></div><div><span>Table price</span><strong>Pending</strong></div></div>
          <p className={styles.disclaimer}>This is a review preview. Availability, inclusions and final pricing must be confirmed before bookings open.</p>
          <button type="button" className={styles.primary} onClick={copyReview}>{copied ? "Summary copied" : "Copy selection summary"}</button>
        </section>
      </div>}
    </main>
  );
}
