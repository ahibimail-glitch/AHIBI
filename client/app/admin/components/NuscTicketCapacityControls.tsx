"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  capacityCount,
  capacityRowIsEditable,
  committedCapacityCount,
  formatCapacityMetric,
} from "@/lib/nuscTicketCapacityMetrics";

type CapacityRow = {
  matchDate: string | null;
  ticketType: string;
  zone?: string | null;
  label: string;
  unit: string;
  capacity?: number | null;
  defaultCapacity: number;
  maxCapacity?: number | null;
  availabilityLimit?: number | null;
  capacityEditable?: boolean;
  sold?: number | null;
  held?: number | null;
  offlineReserved?: number | null;
  available?: number | null;
  limitingMatchAvailability?: number;
  updatedAt?: string | null;
};

type FixtureCapacity = {
  matchDate: string;
  opponent: string;
  capacities: CapacityRow[];
  generalZones?: CapacityRow[];
};

type CapacityOverview = {
  salesEnabled: boolean;
  suiteMappingConfirmed?: boolean;
  fixtures?: FixtureCapacity[];
  seasonPasses?: CapacityRow[];
  seasonBoxes?: CapacityRow;
};

const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/$/, "");

function rowKey(row: CapacityRow) {
  return `${row.matchDate || "global"}:${row.ticketType}:${row.zone || ""}`;
}

function committedCount(row: CapacityRow) {
  return committedCapacityCount(row);
}

export default function NuscTicketCapacityControls() {
  const [overview, setOverview] = useState<CapacityOverview | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [countDrafts, setCountDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [paused, setPaused] = useState<boolean | null>(null);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [pausedCategories, setPausedCategories] = useState<string[]>([]);
  const [pausedMatchDates, setPausedMatchDates] = useState<string[]>([]);
  const [pausedMatchCategories, setPausedMatchCategories] = useState<Record<string, string[]>>({});

  const token = useMemo(() => (
    typeof window === "undefined" ? "" : localStorage.getItem("admin_token") || ""
  ), []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch(`${apiUrl}/api/admin/nusc-home-matches/availability`, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: "include",
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "Unable to load NUSC ticket capacity.");
      setOverview(body.overview as CapacityOverview);
      setDrafts({});
      setCountDrafts({});
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load NUSC ticket capacity.";
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const loadPaused = useCallback(async () => {
    try {
      const response = await fetch(`${apiUrl}/api/admin/nusc-home-matches/sales-paused`, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: "include",
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        setPaused(!!body?.data?.paused);
        setPausedCategories(Array.isArray(body?.data?.pausedCategories) ? body.data.pausedCategories : []);
        setPausedMatchDates(Array.isArray(body?.data?.pausedMatchDates) ? body.data.pausedMatchDates : []);
        setPausedMatchCategories(body?.data?.pausedMatchCategories && typeof body.data.pausedMatchCategories === "object" ? body.data.pausedMatchCategories : {});
      }
    } catch {
      /* ignore — pause status is best-effort */
    }
  }, [token]);

  useEffect(() => {
    void loadPaused();
  }, [loadPaused]);

  const togglePause = async (next: boolean) => {
    setPauseBusy(true);
    try {
      const response = await fetch(`${apiUrl}/api/admin/nusc-home-matches/sales-paused`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        credentials: "include",
        body: JSON.stringify({ paused: next }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "Could not update ticket sales.");
      setPaused(!!body?.data?.paused);
      toast.success(body.message || (next ? "Ticket sales paused." : "Ticket sales resumed."));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update ticket sales.");
    } finally {
      setPauseBusy(false);
    }
  };

  const categories = useMemo(() => {
    if (!overview) return [] as string[];
    const set = new Set<string>();
    (overview.fixtures || []).forEach((fixture) => (fixture.capacities || []).forEach((row) => { if (row.ticketType) set.add(row.ticketType); }));
    set.add("General Pass");
    (overview.seasonPasses || []).forEach((row) => { if (row.ticketType) set.add(row.ticketType); });
    return Array.from(set);
  }, [overview]);

  const toggleCategory = async (category: string) => {
    const next = pausedCategories.includes(category)
      ? pausedCategories.filter((item) => item !== category)
      : [...pausedCategories, category];
    setPauseBusy(true);
    try {
      const response = await fetch(`${apiUrl}/api/admin/nusc-home-matches/sales-paused`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        credentials: "include",
        body: JSON.stringify({ pausedCategories: next }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "Could not update category.");
      setPausedCategories(Array.isArray(body?.data?.pausedCategories) ? body.data.pausedCategories : next);
      toast.success(`${category} ${next.includes(category) ? "paused" : "resumed"}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update category.");
    } finally {
      setPauseBusy(false);
    }
  };

  const updateMatchPause = async (matchDate: string, update: { paused?: boolean; pausedCategories?: string[] }) => {
    setPauseBusy(true);
    try {
      const response = await fetch(`${apiUrl}/api/admin/nusc-home-matches/sales-paused`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        credentials: "include",
        body: JSON.stringify({ matchDate, ...update }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "Could not update this match.");
      setPausedMatchDates(Array.isArray(body?.data?.pausedMatchDates) ? body.data.pausedMatchDates : []);
      setPausedMatchCategories(body?.data?.pausedMatchCategories && typeof body.data.pausedMatchCategories === "object" ? body.data.pausedMatchCategories : {});
      toast.success(update.pausedCategories
        ? `Ticket category for ${matchDate} updated.`
        : `Ticket sales for ${matchDate} ${update.paused ? "paused" : "resumed"}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update this match.");
    } finally {
      setPauseBusy(false);
    }
  };

  const toggleMatchCategory = (matchDate: string, category: string) => {
    const current = pausedMatchCategories[matchDate] || [];
    const next = current.includes(category) ? current.filter((item) => item !== category) : [...current, category];
    void updateMatchPause(matchDate, { pausedCategories: next });
  };

  const saveCounts = async (row: CapacityRow) => {
    if (!row.matchDate) return;
    const key = rowKey(row);
    const sold = Number(countDrafts[key + ':sold'] ?? row.sold ?? 0);
    const held = Number(countDrafts[key + ':held'] ?? row.held ?? 0);
    const saleLimit = capacityCount(row.availabilityLimit ?? row.capacity);
    const reserved = Number(countDrafts[key + ':reserved'] ?? row.offlineReserved ?? 0);
    if (!Number.isSafeInteger(sold) || !Number.isSafeInteger(held) || sold < 0 || held < 0 || saleLimit === null || sold + held + reserved > saleLimit) {
      toast.error('Sold, held, and reserved counts must fit within the current sale limit.');
      return;
    }
    setBusyKey(key + ':counts');
    try {
      const response = await fetch(apiUrl + '/api/admin/nusc-home-matches/availability', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ matchDate: row.matchDate, ticketType: row.ticketType, zone: row.zone || null, sold, held, reserved }),
        credentials: 'include',
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || 'Unable to update sold and held counts.');
      toast.success(row.label + ' counts updated.');
      await loadOverview();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update sold and held counts.');
      await loadOverview();
    } finally {
      setBusyKey(null);
    }
  };

  const saveCapacity = async (row: CapacityRow) => {
    const key = rowKey(row);
    const committed = committedCount(row);
    const currentCapacity = capacityCount(row.capacity);
    const maxCapacity = capacityCount(row.maxCapacity);
    if (!capacityRowIsEditable(row) || committed === null || currentCapacity === null || maxCapacity === null) {
      toast.error("Capacity details are incomplete. Reload the page before changing this row.");
      return;
    }

    const capacity = Number(drafts[`${key}:capacity`] ?? currentCapacity);
    if (!Number.isInteger(capacity) || capacity < committed || capacity > maxCapacity) {
      toast.error(`Enter a whole number from ${committed} to ${maxCapacity}.`);
      return;
    }
    setBusyKey(key);
    try {
      const response = await fetch(`${apiUrl}/api/admin/nusc-home-matches/availability`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ matchDate: row.matchDate, ticketType: row.ticketType, capacity }),
        credentials: "include",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "Unable to update ticket capacity.");
      toast.success(`${row.label} capacity updated.`);
      await loadOverview();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to update ticket capacity.";
      toast.error(message);
      await loadOverview();
    } finally {
      setBusyKey(null);
    }
  };

  const saveAvailability = async (row: CapacityRow) => {
    const key = rowKey(row);
    const committed = committedCount(row);
    const currentAvailability = capacityCount(row.availabilityLimit ?? row.capacity);
    const maxAvailability = capacityCount(row.capacity);
    if (committed === null || currentAvailability === null || maxAvailability === null) {
      toast.error("Availability details are incomplete. Reload the page before changing this row.");
      return;
    }
    const availability = Number(drafts[`${key}:availability`] ?? currentAvailability);
    if (!Number.isInteger(availability) || availability < committed || availability > maxAvailability) {
      toast.error(`Enter a whole number from ${committed} to ${maxAvailability}.`);
      return;
    }
    setBusyKey(`${key}:availability`);
    try {
      const response = await fetch(`${apiUrl}/api/admin/nusc-home-matches/availability`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ matchDate: row.matchDate, ticketType: row.ticketType, zone: row.zone || null, availability }),
        credentials: "include",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message || "Unable to update ticket availability.");
      toast.success(`${row.label} availability updated.`);
      await loadOverview();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to update ticket availability.";
      toast.error(message);
      await loadOverview();
    } finally {
      setBusyKey(null);
    }
  };

  const renderRow = (row: CapacityRow) => {
    const key = rowKey(row);
    const currentCapacity = capacityCount(row.capacity);
    const maxCapacity = capacityCount(row.maxCapacity);
    const committed = committedCount(row);
    const rowEditable = capacityRowIsEditable(row);
    const capacityEditable = row.capacityEditable !== false && !row.zone && rowEditable;
    const draftValue = drafts[`${key}:capacity`] ?? (currentCapacity === null ? "" : String(currentCapacity));
    const changed = currentCapacity !== null && Number(draftValue) !== currentCapacity;
    const currentAvailability = capacityCount(row.availabilityLimit ?? row.capacity);
    const availabilityDraft = drafts[`${key}:availability`] ?? (currentAvailability === null ? "" : String(currentAvailability));
    const availabilityChanged = currentAvailability !== null && Number(availabilityDraft) !== currentAvailability;
    const soldDraft = countDrafts[key + ':sold'] ?? String(row.sold ?? 0);
    const heldDraft = countDrafts[key + ':held'] ?? String(row.held ?? 0);
    const reservedDraft = countDrafts[key + ':reserved'] ?? String(row.offlineReserved ?? 0);
    const countsChanged = Number(soldDraft) !== Number(row.sold ?? 0) || Number(heldDraft) !== Number(row.held ?? 0) || Number(reservedDraft) !== Number(row.offlineReserved ?? 0);
    const availablePreview = Math.max(0, Number(availabilityDraft || 0) - Number(soldDraft || 0) - Number(heldDraft || 0) - Number(reservedDraft || 0));
    return (
      <div key={key} className="grid grid-cols-2 gap-3 border-t border-slate-100 py-4 sm:grid-cols-[minmax(150px,1.3fr)_90px_90px_repeat(4,minmax(70px,0.7fr))_92px_92px_92px] sm:items-center sm:gap-3">
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <p className="font-medium text-slate-900">{row.label}</p>
          <p className="text-xs text-slate-500">{row.unit}{row.matchDate ? ` · ${row.matchDate}` : " · all matches"}</p>
        </div>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          <span>Capacity</span>
          <input
            aria-label={`${row.label} capacity${row.matchDate ? ` for ${row.matchDate}` : ""}`}
            className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm text-slate-900 outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100"
            type="number"
            min={committed ?? undefined}
            max={maxCapacity ?? undefined}
            step={1}
            value={draftValue}
            disabled={!capacityEditable}
            onChange={(event) => setDrafts((current) => ({ ...current, [`${key}:capacity`]: event.target.value }))}
          />
          {row.zone ? <span>Fixed capacity</span> : <span>Max {formatCapacityMetric(row.maxCapacity)}</span>}
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          <span>For sale</span>
          <input
            aria-label={`${row.label} availability${row.matchDate ? ` for ${row.matchDate}` : ""}`}
            className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm text-slate-900 outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100"
            type="number"
            min={committed ?? undefined}
            max={currentCapacity ?? undefined}
            step={1}
            value={availabilityDraft}
            disabled={committed === null || currentAvailability === null}
            onChange={(event) => setDrafts((current) => ({ ...current, [`${key}:availability`]: event.target.value }))}
          />
          <span>Max {formatCapacityMetric(row.capacity)}</span>
        </label>
        {row.matchDate ? (
          <label className="flex flex-col gap-1 text-xs text-slate-500"><span>Sold</span><input aria-label={row.label + ' sold count'} className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm text-slate-900" type="number" min={0} step={1} value={soldDraft} onChange={(event) => setCountDrafts((current) => ({ ...current, [key + ':sold']: event.target.value }))} /></label>
        ) : <Metric label="Sold" value={row.sold} />}
        {row.matchDate ? (
          <label className="flex flex-col gap-1 text-xs text-slate-500"><span>Held</span><input aria-label={row.label + ' held count'} className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm text-slate-900" type="number" min={0} step={1} value={heldDraft} onChange={(event) => setCountDrafts((current) => ({ ...current, [key + ':held']: event.target.value }))} /></label>
        ) : <Metric label="Held" value={row.held} />}
        {row.matchDate ? (
          <label className="flex flex-col gap-1 text-xs text-slate-500"><span>Reserved</span><input aria-label={row.label + ' reserved count'} className="h-9 w-full rounded-md border border-slate-300 px-2 text-sm text-slate-900" type="number" min={0} step={1} value={reservedDraft} onChange={(event) => setCountDrafts((current) => ({ ...current, [key + ':reserved']: event.target.value }))} /></label>
        ) : <Metric label="Reserved" value={row.offlineReserved} />}
        <Metric label="Available" value={row.matchDate ? availablePreview : row.available} strong />
        <Button
          type="button"
          size="sm"
          disabled={!changed || !capacityEditable || busyKey !== null || loading}
          onClick={() => void saveCapacity(row)}
          className="col-span-1 sm:col-span-1"
        >
          {busyKey === key ? "Saving…" : "Save capacity"}
        </Button>
        {row.matchDate && <Button type="button" size="sm" disabled={!countsChanged || busyKey !== null || loading} onClick={() => void saveCounts(row)}>{busyKey === key + ':counts' ? 'Saving…' : 'Save counts'}</Button>}
        <Button
          type="button"
          size="sm"
          disabled={!availabilityChanged || committed === null || busyKey !== null || loading}
          onClick={() => void saveAvailability(row)}
          className="col-span-1 sm:col-span-1"
        >
          {busyKey === `${key}:availability` ? "Saving…" : "Save sale"}
        </Button>
        {!rowEditable && (
          <p className="col-span-2 text-xs text-amber-700 sm:col-span-7">
            Some capacity counts are missing. This row is read-only until all counts load.
          </p>
        )}
      </div>
    );
  };

  if (loading && !overview) {
    return <div className="p-6 text-sm text-slate-600">Loading NUSC availability…</div>;
  }

  if (!overview) {
    return (
      <section className="space-y-4 p-4 sm:p-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">NUSC ticket availability</h1>
          <p className="mt-1 text-sm text-slate-600">Adjust per-match seats, VIP boxes, and season pass limits.</p>
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{loadError || "Capacity information is unavailable."}</div>
        <Button onClick={() => void loadOverview()}>Try again</Button>
      </section>
    );
  }

  return (
    <section className="space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">NUSC ticket availability</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Adjust capacity, sale limits, sold counts, and held counts for each match. Available updates from the sale limit after sold, held, and reserved counts.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className={`rounded-full px-3 py-1 text-xs font-semibold ${overview.salesEnabled ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
            Sales {overview.salesEnabled ? "open" : "closed"}
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-medium ${paused ? "text-red-700" : "text-slate-500"}`}>{paused === null ? "" : paused ? "All NUSC purchases paused" : "Purchases live"}</span>
            <button
              type="button"
              onClick={() => togglePause(!paused)}
              disabled={pauseBusy || paused === null}
              className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${paused ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"}`}
            >
              {paused === null ? "…" : paused ? "Resume all NUSC sales" : "Pause all NUSC sales"}
            </button>
          </div>
        </div>
      </header>

      {categories.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-lg font-semibold text-slate-900">Pause sales by category</h2>
          <p className="mb-3 text-sm text-slate-500">Pause individual ticket categories without stopping all sales. Takes effect immediately.</p>
          <div className="flex flex-wrap gap-2">
            {categories.map((category) => {
              const isPaused = pausedCategories.includes(category);
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => toggleCategory(category)}
                  disabled={pauseBusy}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50 ${isPaused ? "border-red-300 bg-red-50 text-red-700" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"}`}
                >
                  {category} — {isPaused ? "Paused · tap to resume" : "Selling · tap to pause"}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {overview.suiteMappingConfirmed === false && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          United Suite checkout stays closed until all ten physical box numbers are configured.
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-lg font-semibold text-slate-900">Season pass and season box limits</h2>
        <p className="mb-3 text-sm text-slate-500">Season pass availability also follows the lowest remaining per-match inventory.</p>
        {[
          ...(overview.seasonPasses || []),
          ...(overview.seasonBoxes ? [overview.seasonBoxes] : []),
        ].map(renderRow)}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Per-match seats and boxes</h2>
          <p className="mt-1 text-sm text-slate-500">General Pass availability is managed by seating zone. Single Match and Full Box availability is tracked separately for each fixture.</p>
        </div>
        {(overview.fixtures || []).map((fixture) => (
          <article key={fixture.matchDate} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h3 className="font-semibold text-slate-900">{fixture.matchDate} · NUSC vs {fixture.opponent}</h3>
              <button
                type="button"
                disabled={pauseBusy}
                onClick={() => void updateMatchPause(fixture.matchDate, { paused: !pausedMatchDates.includes(fixture.matchDate) })}
                className={`rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50 ${pausedMatchDates.includes(fixture.matchDate) ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-red-300 bg-red-50 text-red-800"}`}
              >
                {pausedMatchDates.includes(fixture.matchDate) ? "Resume this match" : "Pause this match"}
              </button>
            </div>
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-sm font-semibold text-slate-800">Pause a ticket category for this match</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {Array.from(new Set([...(fixture.capacities || []).map((row) => row.ticketType).filter(Boolean), "General Pass"])).map((category) => {
                  const isCategoryPaused = (pausedMatchCategories[fixture.matchDate] || []).includes(category);
                  return (
                    <button
                      key={category}
                      type="button"
                      disabled={pauseBusy || pausedMatchDates.includes(fixture.matchDate)}
                      onClick={() => toggleMatchCategory(fixture.matchDate, category)}
                      aria-pressed={isCategoryPaused}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${isCategoryPaused ? "border-red-300 bg-red-100 text-red-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
                    >
                      {category} · {isCategoryPaused ? "Paused" : "Selling"}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-slate-500">Pausing a match stops all ticket types for that match. Pausing a category affects only that match.</p>
            </div>
            <div className="mt-2">
              {(fixture.capacities || [])
                .filter((row) => row.ticketType !== "General Pass")
                .map(renderRow)}
            </div>
            <h4 className="mt-5 text-sm font-semibold text-slate-800">General Pass by seating zone</h4>
            <div>{(fixture.generalZones || []).map(renderRow)}</div>
          </article>
        ))}
      </section>
      {loadError && <p role="status" className="text-sm text-red-700">{loadError}</p>}
    </section>
  );
}

function Metric({ label, value, strong = false }: { label: string; value: number | null | undefined; strong?: boolean }) {
  return (
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-1 text-sm ${strong ? "font-semibold text-slate-900" : "text-slate-700"}`}>{formatCapacityMetric(value)}</p>
    </div>
  );
}
