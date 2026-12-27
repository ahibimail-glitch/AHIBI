"use client";

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type EventItem = { _id: string; title: string; slug?: string; startDate?: string; wristbandTrackingEnabled?: boolean; ticketTypes: Array<{ _id: string; name: string }> };
type Batch = { _id: string; festivalDay?: string; ticketTypeName: string; color: string; prefix: string; startNumber: number; endNumber: number; nextNumber: number; active: boolean; assignedScannerStaff?: { _id: string; username: string } | null };
type ScannerAccount = { id: string; username: string; isActive: boolean; eventAssignments: null | Array<{ event: string; canIssueWristbands: boolean }> };
type Report = { festivalDays?: string[]; salesByDay?: Array<{ day: string; bookings: number; tickets: number; bandsIssued: number }>; ticketsSold: number; ticketsAwaitingBand: number; totalStock: number; bandsIssued: number; bandsRemaining: number; salesByChannel: Record<string, { bookings: number; tickets: number; bandsIssued: number }>; bandsByColorAndType: Array<{ _id: { day?: string; channel: string; color: string; ticketType: string }; issued: number }> };
const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

async function readApiResponse(response: Response, fallback: string) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('json')) {
    throw new Error(`The wristband API returned a non-JSON response (HTTP ${response.status}). Confirm the backend deployment includes the wristband routes.`);
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`The wristband API returned invalid JSON (HTTP ${response.status}). Confirm the backend deployment is healthy.`);
  }
  if (!response.ok) throw new Error(result.message || fallback);
  return result;
}

export default function WristbandManagement() {
  const router = useRouter();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [scannerAccounts, setScannerAccounts] = useState<ScannerAccount[]>([]);
  const [eventId, setEventId] = useState('');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [festivalDays, setFestivalDays] = useState<string[]>([]);
  const [festivalDay, setFestivalDay] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [ticketTypeId, setTicketTypeId] = useState('');
  const [assignedStaffId, setAssignedStaffId] = useState('');
  const [reassignmentStaffByBatch, setReassignmentStaffByBatch] = useState<Record<string, string>>({});
  const [color, setColor] = useState('');
  const [prefix, setPrefix] = useState('');
  const [startNumber, setStartNumber] = useState('1');
  const [endNumber, setEndNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const headers = useCallback(() => {
    const token = localStorage.getItem('admin_token');
    if (!token) { router.replace('/admin/login'); throw new Error('Admin sign-in is required.'); }
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  }, [router]);
  const loadEvents = useCallback(async () => {
    const response = await fetch(`${apiUrl}/api/admin/events?status=approved`, { headers: headers() });
    const result = await readApiResponse(response, 'Unable to load events.');
    setEvents(result.data?.events || []);
  }, [headers]);
  const loadScannerAccounts = useCallback(async () => {
    const response = await fetch(`${apiUrl}/api/admin/scanner-staff`, { headers: headers() });
    const result = await readApiResponse(response, 'Unable to load scanner accounts.');
    setScannerAccounts(result.data || []);
  }, [headers]);
  const loadEvent = useCallback(async (id: string) => {
    if (!id) return;
    const [stockResponse, reportResponse] = await Promise.all([
      fetch(`${apiUrl}/api/admin/wristbands/${id}`, { headers: headers() }),
      fetch(`${apiUrl}/api/admin/wristbands/${id}/report`, { headers: headers() }),
    ]);
    const [stock, stats] = await Promise.all([
      readApiResponse(stockResponse, 'Unable to load band stock.'),
      readApiResponse(reportResponse, 'Unable to load band report.'),
    ]);
    setBatches(stock.data?.batches || []); setFestivalDays(stock.data?.festivalDays || []); setFestivalDay((current) => current && (stock.data?.festivalDays || []).includes(current) ? current : (stock.data?.festivalDays || [])[0] || ''); setReport(stats.data);
  }, [headers]);
  useEffect(() => {
    void loadEvents().catch((e) => setError(e instanceof Error ? e.message : 'Unable to load events.'));
    void loadScannerAccounts().catch((e) => setError(e instanceof Error ? e.message : 'Unable to load scanner accounts.'));
  }, [loadEvents, loadScannerAccounts]);
  useEffect(() => {
    const chosen = events.find((event) => event._id === eventId);
    setTicketTypeId(chosen?.ticketTypes?.[0]?._id || '');
    setAssignedStaffId('');
    if (eventId) void loadEvent(eventId).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load wristband data.'));
  }, [eventId, events, loadEvent]);
  const createBatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(`${apiUrl}/api/admin/wristbands/${eventId}/batches`, { method: 'POST', headers: headers(), body: JSON.stringify({ ticketTypeId, color, prefix, startNumber: Number(startNumber), endNumber: Number(endNumber), ...(festivalDay ? { festivalDay } : {}), ...(assignedStaffId ? { assignedScannerStaff: assignedStaffId } : {}) }) });
      const result = await readApiResponse(response, 'Unable to add wristbands.');
      setNotice('Band range added. Wristband tracking is now enabled for this event.'); setColor(''); setPrefix(''); setEndNumber(''); setAssignedStaffId('');
      await loadEvent(eventId); await loadEvents();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to add wristbands.'); }
    finally { setBusy(false); }
  };
  const reassignBatch = async (batch: Batch) => {
    const nextStaffId = reassignmentStaffByBatch[batch._id] ?? batch.assignedScannerStaff?._id ?? '';
    if (!batch.active || batch.nextNumber !== batch.startNumber) {
      setError('Only active ranges with no issued wristbands can be reassigned.');
      return;
    }
    if (nextStaffId === (batch.assignedScannerStaff?._id || '')) {
      setError('Choose a different employee or Shared event stock.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch(`${apiUrl}/api/admin/wristbands/${eventId}/batches/${batch._id}/assignee`, {
        method: 'PATCH', headers: headers(),
        body: JSON.stringify({ assignedScannerStaff: nextStaffId || null }),
      });
      await readApiResponse(response, 'Unable to reassign this stock range.');
      const staffName = staffForEvent.find((account) => account.id === nextStaffId)?.username || 'Shared event stock';
      setNotice(`Range ${batch.prefix}${batch.startNumber}-${batch.prefix}${batch.endNumber} assigned to ${staffName}.`);
      await loadEvent(eventId);
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to reassign this stock range.'); }
    finally { setBusy(false); }
  };
  const selectedEvent = events.find((event) => event._id === eventId);
  const formatFestivalDay = (day: string) => { const date = new Date(`${day}T00:00:00`); return `Day ${festivalDays.indexOf(day) + 1} · ${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`; };
  const staffForEvent = scannerAccounts.filter((account) => account.isActive && account.eventAssignments?.some((assignment) => assignment.event === eventId && assignment.canIssueWristbands));
  const normTitle = (title: string) => String(title || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const hornbillFestival = events.find((event) => { const t = normTitle(event.title); return t.includes('hornbill') && t.includes('festival') && t.includes('2026') && !t.includes('music'); });
  const hornbillMusic = events.find((event) => { const t = normTitle(event.title); return t.includes('hornbill') && t.includes('music') && t.includes('festival') && t.includes('2026'); });
  const hornbillTabs = [ { label: 'Hornbill Festival 2026', event: hornbillFestival }, { label: 'Hornbill Music Festival 2026', event: hornbillMusic } ];
  return <section className="mx-auto max-w-6xl space-y-6">
    <header><p className="text-xs font-semibold uppercase tracking-widest text-red-700">Venue operations</p><h1 className="mt-1 text-2xl font-bold text-slate-950">Wristband inventory</h1><p className="mt-2 text-sm text-slate-600">Assign a numbered band when a ticket is checked in. Stock and issued counts include both online and box-office bookings.</p></header>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}{notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Hornbill wristband tracking">
      {hornbillTabs.map((tab) => {
        const active = !!tab.event && tab.event._id === eventId;
        return <button key={tab.label} type="button" role="tab" aria-selected={active} disabled={!tab.event} onClick={() => tab.event && setEventId(tab.event._id)} className={`rounded-lg border px-4 py-2 text-sm font-semibold ${active ? 'border-red-700 bg-red-700 text-white' : tab.event ? 'border-slate-300 bg-white text-slate-800 hover:border-red-400' : 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'}`}>{tab.label}{tab.event ? '' : ' (not found)'}</button>;
      })}
    </div>
    <label className="block max-w-xl text-sm font-medium text-slate-800">Event<select value={eventId} onChange={(e) => setEventId(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"><option value="">Select event</option>{events.map((event) => <option key={event._id} value={event._id}>{event.title}</option>)}</select></label>
    {eventId && <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{[['Tickets sold', report?.ticketsSold ?? 0], ['Awaiting band', report?.ticketsAwaitingBand ?? 0], ['Stock received', report?.totalStock ?? 0], ['Bands issued', report?.bandsIssued ?? 0], ['Bands remaining', report?.bandsRemaining ?? 0]].map(([label, value]) => <div key={String(label)} className="rounded-xl border bg-white p-4"><p className="text-sm text-slate-500">{label}</p><p className="mt-1 text-2xl font-semibold text-slate-950">{value}</p></div>)}</div>
      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={createBatch} className="space-y-4 rounded-xl border bg-white p-5"><h2 className="font-semibold text-slate-900">Add band stock range</h2>{festivalDays.length > 0 && <label className="block text-sm">Festival day<select required value={festivalDay} onChange={(e) => setFestivalDay(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">{festivalDays.map((day) => <option key={day} value={day}>{formatFestivalDay(day)}</option>)}</select><span className="mt-1 block text-xs text-slate-500">Add a separate color and serial range for each day. Existing day stock and sales stay unchanged.</span></label>}<label className="block text-sm">Ticket type<select required value={ticketTypeId} onChange={(e) => setTicketTypeId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">{(selectedEvent?.ticketTypes || []).map((ticket) => <option key={ticket._id} value={ticket._id}>{ticket.name}</option>)}</select></label><div className="grid grid-cols-2 gap-3"><label className="text-sm">Band color<input required maxLength={40} value={color} onChange={(e) => setColor(e.target.value)} placeholder="Red" className="mt-1 w-full rounded-lg border px-3 py-2" /></label><label className="text-sm">Prefix (optional)<input maxLength={24} value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="VIP-" className="mt-1 w-full rounded-lg border px-3 py-2" /></label><label className="text-sm">First serial<input required type="number" min="0" value={startNumber} onChange={(e) => setStartNumber(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" /></label><label className="text-sm">Last serial<input required type="number" min={startNumber} value={endNumber} onChange={(e) => setEndNumber(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" /></label></div><label className="block text-sm">Assign this range to a staff member (optional)<select value={assignedStaffId} onChange={(e) => setAssignedStaffId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2"><option value="">Shared event stock</option>{staffForEvent.map((account) => <option key={account.id} value={account.id}>{account.username}</option>)}</select><span className="mt-1 block text-xs text-slate-500">Assigned ranges are issued to that staff member first. Shared ranges remain available to authorized staff.</span></label><button disabled={busy || !ticketTypeId || (festivalDays.length > 0 && !festivalDay)} className="rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Add stock range</button></form>
        <div className="rounded-xl border bg-white p-5"><h2 className="font-semibold text-slate-900">Sales channel totals</h2><div className="mt-4 grid grid-cols-2 gap-3">{(['online', 'on-spot'] as const).map((channel) => <div key={channel} className="rounded-lg bg-slate-50 p-4"><h3 className="font-semibold capitalize">{channel === 'on-spot' ? 'Box office' : 'Online'}</h3><p className="mt-2 text-sm text-slate-600">{report?.salesByChannel?.[channel]?.bookings || 0} bookings - {report?.salesByChannel?.[channel]?.tickets || 0} tickets</p><p className="mt-1 text-sm text-slate-600">{report?.salesByChannel?.[channel]?.bandsIssued || 0} bands issued</p></div>)}</div></div>
      </div>
      <div className="overflow-hidden rounded-xl border bg-white"><h2 className="border-b px-5 py-4 font-semibold">Daily festival sales</h2>{!report?.salesByDay?.length ? <p className="p-5 text-sm text-slate-500">Daily breakdown is available for Hornbill events.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr>{['Festival day', 'Bookings', 'Tickets sold', 'Bands issued'].map((item) => <th key={item} className="px-5 py-3 font-medium">{item}</th>)}</tr></thead><tbody className="divide-y">{report.salesByDay.map((row) => <tr key={row.day}><td className="px-5 py-3">{formatFestivalDay(row.day)}</td><td className="px-5 py-3">{row.bookings}</td><td className="px-5 py-3">{row.tickets}</td><td className="px-5 py-3 font-semibold">{row.bandsIssued}</td></tr>)}</tbody></table></div>}</div>
      <div className="overflow-hidden rounded-xl border bg-white"><h2 className="border-b px-5 py-4 font-semibold">Bands issued by color, ticket type and sales channel</h2>{!report?.bandsByColorAndType?.length ? <p className="p-5 text-sm text-slate-500">No bands have been issued yet.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr>{['Festival day', 'Color', 'Ticket type', 'Sales channel', 'Bands issued'].map((item) => <th key={item} className="px-5 py-3 font-medium">{item}</th>)}</tr></thead><tbody className="divide-y">{report.bandsByColorAndType.map((row) => <tr key={`${row._id.day || 'legacy'}-${row._id.channel}-${row._id.color}-${row._id.ticketType}`}><td className="px-5 py-3">{festivalDays.length ? formatFestivalDay(row._id.day || festivalDays[0]) : '—'}</td><td className="px-5 py-3">{row._id.color}</td><td className="px-5 py-3">{row._id.ticketType}</td><td className="px-5 py-3">{row._id.channel === 'on-spot' ? 'Box office' : 'Online'}</td><td className="px-5 py-3 font-semibold">{row.issued}</td></tr>)}</tbody></table></div>}</div>
      <div className="overflow-hidden rounded-xl border bg-white"><h2 className="border-b px-5 py-4 font-semibold">Assigned ranges — issued &amp; remaining per employee</h2>{batches.length === 0 ? <p className="p-5 text-sm text-slate-500">No stock ranges added yet.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr>{['Festival day', 'Ticket type', 'Color', 'Range', 'Assigned to', 'Issued', 'Remaining', 'Next serial', 'Status', 'Reassign unused range'].map((item) => <th key={item} className="px-5 py-3 font-medium">{item}</th>)}</tr></thead><tbody className="divide-y">{batches.map((batch) => {
            const issued = Math.max(0, batch.nextNumber - batch.startNumber);
            const remaining = Math.max(0, batch.endNumber - batch.nextNumber + 1);
            const currentAssignee = batch.assignedScannerStaff?._id || '';
            const nextAssignee = reassignmentStaffByBatch[batch._id] ?? currentAssignee;
            const canReassign = batch.active && issued === 0 && batch.nextNumber === batch.startNumber;
            return <tr key={batch._id}>
              <td className="px-5 py-3">{festivalDays.length ? formatFestivalDay(batch.festivalDay || festivalDays[0]) : '—'}</td><td className="px-5 py-3">{batch.ticketTypeName}</td>
              <td className="px-5 py-3">{batch.color}</td>
              <td className="px-5 py-3">{batch.prefix}{batch.startNumber}-{batch.prefix}{batch.endNumber}</td>
              <td className="px-5 py-3">{batch.assignedScannerStaff?.username || 'Shared stock'}</td>
              <td className="px-5 py-3 font-semibold">{issued}</td>
              <td className="px-5 py-3 font-semibold">{remaining}</td>
              <td className="px-5 py-3">{batch.nextNumber <= batch.endNumber ? `${batch.prefix}${batch.nextNumber}` : 'Exhausted'}</td>
              <td className="px-5 py-3">{batch.active ? 'Active' : 'Closed'}</td>
              <td className="min-w-64 px-5 py-3">
                {canReassign ? <div className="flex items-center gap-2">
                  <select aria-label={`Reassign range ${batch.prefix}${batch.startNumber}-${batch.prefix}${batch.endNumber}`} value={nextAssignee} onChange={(e) => setReassignmentStaffByBatch((previous) => ({ ...previous, [batch._id]: e.target.value }))} disabled={busy} className="min-w-36 rounded-lg border px-2 py-2">
                    <option value="">Shared event stock</option>
                    {staffForEvent.map((account) => <option key={account.id} value={account.id}>{account.username}</option>)}
                  </select>
                  <button type="button" onClick={() => void reassignBatch(batch)} disabled={busy || nextAssignee === currentAssignee} className="rounded-lg bg-slate-950 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Assign</button>
                </div> : <span className="text-xs text-slate-500">Locked after first wristband is issued</span>}
              </td>
            </tr>;
          })}</tbody></table></div>}</div>
    </>}
  </section>;
}
