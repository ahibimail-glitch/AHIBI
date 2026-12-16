"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

type Day = { date: string; onlineTickets: number; boxOfficeTickets: number };

export default function DailyEventSales({ eventId }: { eventId: string }) {
  const [days, setDays] = useState<Day[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const api = process.env.NEXT_PUBLIC_API_URL;
  const headers = () => ({ Authorization: `Bearer ${localStorage.getItem("admin_token") || ""}` });

  async function load() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${api}/api/admin/bookings/stats?eventIds=${eventId}`, { headers: headers() });
      if (!response.ok) throw new Error("Could not load sales");
      const data = await response.json();
      setDays(data.festivalDays || []);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load sales"); }
    finally { setBusy(false); }
  }

  async function exportExcel() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${api}/api/admin/bookings/export?eventIds=${eventId}`, { headers: headers() });
      if (!response.ok) throw new Error("Could not export sales");
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(await response.text(), { type: "string", raw: true });
      XLSX.writeFile(workbook, "Noel_Christmas_Wonderland_Sales.xlsx");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not export sales"); }
    finally { setBusy(false); }
  }

  return <section className="rounded-lg border p-3 space-y-3">
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={load} disabled={busy}>View daily sales</Button>
      <Button variant="outline" onClick={exportExcel} disabled={busy}>Export Excel</Button>
    </div>
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {days && <table className="w-full text-sm text-left">
      <thead><tr><th>Date</th><th>Tickets sold</th></tr></thead>
      <tbody>{days.length ? days.map(d => <tr key={d.date}><td>{d.date}</td><td>{d.onlineTickets + d.boxOfficeTickets}</td></tr>) : <tr><td colSpan={2}>No completed sales yet.</td></tr>}</tbody>
    </table>}
  </section>;
}
