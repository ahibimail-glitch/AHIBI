"use client";

import { useEffect, useMemo, useState } from "react";
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { ChevronDown, ChevronUp, Download, Filter, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface Booking {
  _id: string;
  eventId?: string;
  eventTitle?: string;
  event?: { _id?: string; title?: string };
  eventSnapshot?: { _id?: string; title?: string; startDate?: string };
  user?: { name?: string; email?: string; phone?: string };
  bookedAt: string;
  ticketType?: string;
  quantity?: number;
  total?: number;
  status?: string;
  paymentId?: string;
  paymentStatus?: string;
  selectedDate?: string;
  bookingSource?: "online" | "on-spot";
  country?: string;
  state?: string;
  modeOfPayment?: string;
  visitorType?: string;
}

interface FilterOptions {
  events: Array<{ _id: string; title: string; category: string }>;
  ticketTypes: string[];
  statuses: string[];
  countries: string[];
  states: string[];
  visitorTypes: string[];
}

interface BookingPage {
  bookings: Booking[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface BookingStats {
  totalBookings: number;
  totalTickets: number;
  festivalDays?: Array<{
    date: string;
    onlineBookings: number;
    onlineTickets: number;
    boxOfficeBookings: number;
    boxOfficeTickets: number;
  }>;
}

interface TicketFilters {
  eventIds: string;
  eventId?: string;
  paymentSource?: string;
  ticketType?: string;
  status?: string;
  country?: string;
  state?: string;
  visitorType?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

async function adminJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("admin_token");
  const headers = new Headers(init.headers);
  headers.set("Authorization", token ? `Bearer ${token}` : "");
  headers.set("Accept", "application/json");
  const response = await fetch(`${API_URL}${path}`, { ...init, headers, credentials: "include", mode: "cors" });
  if (!response.ok) {
    const body = await response.json().catch((): null => null);
    throw new Error(body?.message || "The booking request failed.");
  }
  return response.json() as Promise<T>;
}

function toQueryString(values: object) {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (typeof value === "string" && value) params.set(key, value);
  });
  return params.toString();
}

function localDayStart(value: string) {
  return new Date(`${value}T00:00:00`).toISOString();
}

function localDayAfter(value: string) {
  return addDays(new Date(`${value}T00:00:00`), 1).toISOString();
}

export default function EventTicketBookings({ title, eventIds, hornbillDateCorrection }: { title: string; eventIds: string[]; hornbillDateCorrection?: 'day' | 'music' }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }));
  return (
    <QueryClientProvider client={queryClient}>
      <EventTicketBookingsContent title={title} eventIds={eventIds} hornbillDateCorrection={hornbillDateCorrection} />
    </QueryClientProvider>
  );
}

function EventTicketBookingsContent({ title, eventIds, hornbillDateCorrection }: { title: string; eventIds: string[]; hornbillDateCorrection?: 'day' | 'music' }) {
  const queryClient = useQueryClient();
  const isBrowser = typeof window !== "undefined";
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState("all");
  const [selectedTicketType, setSelectedTicketType] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [selectedSource, setSelectedSource] = useState("all");
  const [selectedCountry, setSelectedCountry] = useState("all");
  const [selectedState, setSelectedState] = useState("all");
  const [selectedVisitorType, setSelectedVisitorType] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [exporting, setExporting] = useState(false);
  const [selectedBookingIds, setSelectedBookingIds] = useState<string[]>([]);
  const [correctionDate, setCorrectionDate] = useState('');

  const eventScope = eventIds.join(",");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const filters = useMemo<TicketFilters>(
    () => ({
      eventIds: eventScope,
      eventId: selectedEvent === "all" ? undefined : selectedEvent,
      paymentSource: selectedSource === "all" ? undefined : selectedSource,
      ticketType: selectedTicketType === "all" ? undefined : selectedTicketType,
      status: selectedStatus === "all" ? undefined : selectedStatus,
      country: selectedCountry === "all" ? undefined : selectedCountry,
      state: selectedState === "all" ? undefined : selectedState,
      visitorType: selectedVisitorType === "all" ? undefined : selectedVisitorType,
      search: debouncedSearch || undefined,
      startDate: startDate ? localDayStart(startDate) : undefined,
      endDate: endDate ? localDayAfter(endDate) : undefined,
    }),
    [eventScope, selectedEvent, selectedSource, selectedTicketType, selectedStatus, selectedCountry, selectedState, selectedVisitorType, debouncedSearch, startDate, endDate],
  );
  const filterQuery = useMemo(() => toQueryString(filters), [filters]);
  const pageQuery = useMemo(
    () => toQueryString({ ...filters, page: String(page), limit: String(pageSize), view: "tickets" }),
    [filters, page, pageSize],
  );

  const optionQuery = useQuery({
    queryKey: ["admin-ticket-booking-options", eventScope],
    queryFn: () => adminJson<FilterOptions>(`/api/admin/bookings/options?eventIds=${encodeURIComponent(eventScope)}`),
    enabled: isBrowser,
    staleTime: 5 * 60 * 1000,
  });
  const bookingsQuery = useQuery({
    queryKey: ["admin-ticket-bookings", pageQuery],
    queryFn: () => adminJson<BookingPage>(`/api/admin/bookings?${pageQuery}`),
    enabled: isBrowser,
    placeholderData: (previousData) => previousData,
    staleTime: 30 * 1000,
  });
  const statsQuery = useQuery({
    queryKey: ["admin-ticket-booking-stats", filterQuery],
    queryFn: () => adminJson<BookingStats>(`/api/admin/bookings/stats?${filterQuery}`),
    enabled: isBrowser,
    staleTime: 30 * 1000,
  });
  const festivalDayStatsQuery = useQuery({
    queryKey: ["admin-hornbill-daywise-booking-stats", eventScope],
    queryFn: () => adminJson<BookingStats>(`/api/admin/bookings/stats?eventIds=${encodeURIComponent(eventScope)}`),
    enabled: isBrowser && Boolean(hornbillDateCorrection && eventScope),
    staleTime: 30 * 1000,
  });

  const cancelMutation = useMutation({
    mutationFn: (bookingId: string) => adminJson<{ message: string }>(`/api/admin/bookings/${bookingId}`, { method: "DELETE" }),
    onSuccess: (result, _bookingId) => {
      const currentPage = queryClient.getQueryData<BookingPage>(["admin-ticket-bookings", pageQuery]);
      if (page > 1 && currentPage?.bookings.length === 1) setPage((current) => current - 1);
      queryClient.invalidateQueries({ queryKey: ["admin-ticket-bookings"] });
      queryClient.invalidateQueries({ queryKey: ["admin-ticket-booking-stats"] });
      toast.success(result.message || "Booking cancelled and retained for audit");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Failed to cancel booking"),
  });

  const dateCorrectionMutation = useMutation({
    mutationFn: (bookingIds: string[]) => adminJson<{ message: string }>('/api/admin/bookings/hornbill-date-correction', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingIds, selectedDate: correctionDate, kind: hornbillDateCorrection }),
    }),
    onSuccess: (result) => {
      setSelectedBookingIds([]);
      setCorrectionDate('');
      queryClient.invalidateQueries({ queryKey: ['admin-ticket-bookings'] });
      queryClient.invalidateQueries({ queryKey: ['admin-ticket-booking-stats'] });
      toast.success(result.message || 'Festival ticket dates updated.');
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Could not move these tickets.'),
  });

  const bookings = bookingsQuery.data?.bookings || [];
  const total = statsQuery.data?.totalBookings ?? bookingsQuery.data?.pagination.total ?? 0;
  const options = optionQuery.data;
  const activeFiltersCount = [
    debouncedSearch,
    selectedEvent !== "all" ? selectedEvent : "",
    selectedTicketType !== "all" ? selectedTicketType : "",
    selectedStatus !== "all" ? selectedStatus : "",
    selectedSource !== "all" ? selectedSource : "",
    selectedCountry !== "all" ? selectedCountry : "",
    selectedState !== "all" ? selectedState : "",
    selectedVisitorType !== "all" ? selectedVisitorType : "",
    startDate,
    endDate,
  ].filter(Boolean).length;
  const totalPages = Math.max(1, bookingsQuery.data?.pagination.totalPages || 0);
  const firstRow = total ? (page - 1) * pageSize + 1 : 0;
  const lastRow = Math.min((page - 1) * pageSize + bookings.length, total);
  const festivalDateRows = hornbillDateCorrection
    ? Array.from({ length: hornbillDateCorrection === "music" ? 9 : 10 }, (_, index) => {
        const day = index + (hornbillDateCorrection === "music" ? 2 : 1);
        const date = `2026-12-${String(day).padStart(2, "0")}`;
        const counts = festivalDayStatsQuery.data?.festivalDays?.find((row) => row.date === date);
        return {
          date,
          onlineBookings: counts?.onlineBookings || 0,
          onlineTickets: counts?.onlineTickets || 0,
          boxOfficeBookings: counts?.boxOfficeBookings || 0,
          boxOfficeTickets: counts?.boxOfficeTickets || 0,
        };
      })
    : [];
  const festivalDayTotals = festivalDateRows.reduce(
    (totals, row) => ({
      onlineBookings: totals.onlineBookings + row.onlineBookings,
      onlineTickets: totals.onlineTickets + row.onlineTickets,
      boxOfficeBookings: totals.boxOfficeBookings + row.boxOfficeBookings,
      boxOfficeTickets: totals.boxOfficeTickets + row.boxOfficeTickets,
    }),
    { onlineBookings: 0, onlineTickets: 0, boxOfficeBookings: 0, boxOfficeTickets: 0 },
  );

  const clearAllFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setSelectedEvent("all");
    setSelectedTicketType("all");
    setSelectedStatus("all");
    setSelectedSource("all");
    setSelectedCountry("all");
    setSelectedState("all");
    setSelectedVisitorType("all");
    setStartDate("");
    setEndDate("");
    setPage(1);
  };

  const setFilter = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };

  const cancelBooking = (bookingId: string) => {
    if (!window.confirm("Cancel this booking only if it is unpaid and pending? Booking records and audit history are retained.")) return;
    cancelMutation.mutate(bookingId);
  };

  const moveSelectedTickets = () => {
    if (!hornbillDateCorrection || !correctionDate || selectedBookingIds.length === 0) return;
    const dateLabel = format(new Date(`${correctionDate}T12:00:00`), 'MMMM d, yyyy');
    if (!window.confirm(`Move ${selectedBookingIds.length} selected paid ticket(s) to ${dateLabel}? This replaces each QR code, keeps the original payment, and updates the customer's dashboard.`)) return;
    dateCorrectionMutation.mutate(selectedBookingIds);
  };

  const handleExport = async () => {
    try {
      setExporting(true);
      const token = localStorage.getItem("admin_token");
      const response = await fetch(`${API_URL}/api/admin/bookings/export?${filterQuery}`, {
        headers: { Authorization: token ? `Bearer ${token}` : "", Accept: "text/csv" },
        credentials: "include",
        mode: "cors",
      });
      if (!response.ok) {
        const body = await response.json().catch((): null => null);
        throw new Error(body?.message || "Failed to export bookings");
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${title.toLowerCase().replace(/\s+/g, "_")}_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to export bookings");
    } finally {
      setExporting(false);
    }
  };

  if (bookingsQuery.isPending && !bookingsQuery.data) {
    return <div className="py-8 text-center text-sm text-gray-600">Loading {title.toLowerCase()}…</div>;
  }
  if (bookingsQuery.isError && !bookingsQuery.data) {
    return (
      <div className="py-8 text-center">
        <p className="mb-3 text-sm text-red-600">{bookingsQuery.error.message}</p>
        <Button variant="outline" onClick={() => bookingsQuery.refetch()}>Try again</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>
            {statsQuery.data
              ? `${statsQuery.data.totalBookings.toLocaleString()} bookings · ${statsQuery.data.totalTickets.toLocaleString()} tickets`
              : `${total.toLocaleString()} bookings`}
            {` for selected ${title.startsWith("HMF") ? "HMF" : "HF"} events`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {hornbillDateCorrection && (
              <section className="rounded-lg border bg-white p-4" aria-label="Hornbill bookings by festival day">
                <div className="mb-3">
                  <h3 className="font-semibold text-slate-900">Bookings by festival day</h3>
                  <p className="text-xs text-slate-600">Counts include confirmed or checked-in bookings with completed payment. This tab is scoped to {hornbillDateCorrection === "music" ? "Hornbill Music Festival" : "Hornbill Festival"} only.</p>
                </div>
                {festivalDayStatsQuery.isLoading ? (
                  <p className="py-4 text-sm text-slate-500">Loading daily booking totals…</p>
                ) : festivalDayStatsQuery.isError ? (
                  <p role="alert" className="py-4 text-sm text-red-600">Could not load daily booking totals: {festivalDayStatsQuery.error.message}</p>
                ) : !Array.isArray(festivalDayStatsQuery.data?.festivalDays) ? (
                  <p role="status" className="py-4 text-sm text-amber-800">Daily totals are waiting for the Render backend update. Refresh this page after the backend deploys.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Festival date</TableHead>
                          <TableHead className="text-right">Online bookings</TableHead>
                          <TableHead className="text-right">Online tickets</TableHead>
                          <TableHead className="text-right">Box-office bookings</TableHead>
                          <TableHead className="text-right">Box-office tickets</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {festivalDateRows.map((row) => (
                          <TableRow key={row.date}>
                            <TableCell>{format(new Date(`${row.date}T12:00:00`), "EEE, d MMM")}</TableCell>
                            <TableCell className="text-right font-medium">{row.onlineBookings.toLocaleString()}</TableCell>
                            <TableCell className="text-right">{row.onlineTickets.toLocaleString()}</TableCell>
                            <TableCell className="text-right">{row.boxOfficeBookings.toLocaleString()}</TableCell>
                            <TableCell className="text-right">{row.boxOfficeTickets.toLocaleString()}</TableCell>
                          </TableRow>
                        ))}
                        <TableRow className="bg-slate-50 font-semibold">
                          <TableCell>Total</TableCell>
                          <TableCell className="text-right">{festivalDayTotals.onlineBookings.toLocaleString()}</TableCell>
                          <TableCell className="text-right">{festivalDayTotals.onlineTickets.toLocaleString()}</TableCell>
                          <TableCell className="text-right">{festivalDayTotals.boxOfficeBookings.toLocaleString()}</TableCell>
                          <TableCell className="text-right">{festivalDayTotals.boxOfficeTickets.toLocaleString()}</TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </div>
                )}
              </section>
            )}
            {hornbillDateCorrection && (
              <div className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-1">
                  <p className="font-semibold text-amber-950">Move paid festival tickets to another date</p>
                  <p className="text-xs text-amber-900">Select tickets for one customer and event. AHIBI keeps the payment, replaces the QR code, and records the change.</p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid gap-1 text-xs font-medium text-amber-950">
                    New event date
                    <Input type="date" min={hornbillDateCorrection === 'music' ? '2026-12-02' : '2026-12-01'} max="2026-12-10" value={correctionDate} onChange={(event) => setCorrectionDate(event.target.value)} />
                  </label>
                  <Button type="button" disabled={!selectedBookingIds.length || !correctionDate || dateCorrectionMutation.isPending} onClick={moveSelectedTickets}>
                    {dateCorrectionMutation.isPending ? 'Updating tickets…' : selectedBookingIds.length ? `Move ${selectedBookingIds.length} selected` : 'Move selected tickets'}
                  </Button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Input
                placeholder="Search by event, name, email, phone"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="min-w-56 flex-1"
              />
              <Button variant="outline" onClick={() => setShowFilters((shown) => !shown)} className="whitespace-nowrap">
                <Filter className="mr-2 h-4 w-4" />
                Filters
                {activeFiltersCount > 0 && <Badge variant="secondary" className="ml-2">{activeFiltersCount}</Badge>}
                {showFilters ? <ChevronUp className="ml-2 h-4 w-4" /> : <ChevronDown className="ml-2 h-4 w-4" />}
              </Button>
              {activeFiltersCount > 0 && <Button variant="ghost" size="sm" onClick={clearAllFilters}><X className="mr-2 h-4 w-4" />Clear</Button>}
              <Button variant="outline" onClick={handleExport} disabled={total === 0 || exporting}>
                <Download className="mr-2 h-4 w-4" />{exporting ? "Preparing…" : "Export CSV"}
              </Button>
            </div>

            {showFilters && (
              <Card className="border-2">
                <CardContent className="pt-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                    <FilterSelect label="Event" value={selectedEvent} onChange={setFilter(setSelectedEvent)} options={options?.events.map((event) => ({ value: event._id, label: event.title })) || []} allLabel="All Events" />
                    <FilterSelect label="Ticket Type" value={selectedTicketType} onChange={setFilter(setSelectedTicketType)} options={options?.ticketTypes.map((value) => ({ value, label: value })) || []} allLabel="All Types" />
                    <FilterSelect label="Status" value={selectedStatus} onChange={setFilter(setSelectedStatus)} options={options?.statuses.map((value) => ({ value, label: value })) || []} allLabel="All Statuses" />
                    <FilterSelect label="Source" value={selectedSource} onChange={setFilter(setSelectedSource)} options={[{ value: "online", label: "Online" }, { value: "manual", label: "Manual" }]} allLabel="All Sources" />
                    <FilterSelect label="Country" value={selectedCountry} onChange={setFilter(setSelectedCountry)} options={options?.countries.map((value) => ({ value, label: value })) || []} allLabel="All Countries" />
                    <FilterSelect label="State" value={selectedState} onChange={setFilter(setSelectedState)} options={options?.states.map((value) => ({ value, label: value })) || []} allLabel="All States" />
                    <div className="space-y-2">
                      <label className="text-sm font-medium">Start Date</label>
                      <Input type="date" value={startDate} onChange={(event) => { setStartDate(event.target.value); setPage(1); }} />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium">End Date</label>
                      <Input type="date" value={endDate} onChange={(event) => { setEndDate(event.target.value); setPage(1); }} />
                    </div>
                    <FilterSelect label="Visitor Type" value={selectedVisitorType} onChange={setFilter(setSelectedVisitorType)} options={options?.visitorTypes.map((value) => ({ value, label: value })) || []} allLabel="All Visitor Types" />
                  </div>
                </CardContent>
              </Card>
            )}

            {bookingsQuery.isError && bookingsQuery.data && <p className="text-sm text-red-600">Could not refresh this page: {bookingsQuery.error.message}</p>}
            <div className="flex items-center justify-between text-sm text-gray-600">
              <span>Showing <strong>{firstRow.toLocaleString()}–{lastRow.toLocaleString()}</strong> of <strong>{total.toLocaleString()}</strong> bookings</span>
            </div>
          </div>

          <div className={bookingsQuery.isFetching ? "overflow-x-auto rounded-md border opacity-60" : "overflow-x-auto rounded-md border"}>
            <Table>
              <TableHeader>
                <TableRow>
                  {hornbillDateCorrection && <TableHead className="w-10">Select</TableHead>}
                  <TableHead>Event</TableHead>
                  <TableHead>Ticket Type</TableHead>
                  {hornbillDateCorrection && <TableHead>Ticket Date</TableHead>}
                  <TableHead>Qty</TableHead>
                  <TableHead>Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Country</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Mode of Payment</TableHead>
                  <TableHead>Visitor Type</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Booked At</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bookings.map((booking) => (
                  <TableRow key={booking._id}>
                    {hornbillDateCorrection && <TableCell><input type="checkbox" aria-label={`Select ticket for ${booking.user?.name || 'customer'}`} checked={selectedBookingIds.includes(booking._id)} disabled={booking.status !== 'confirmed' || booking.paymentStatus !== 'completed' || dateCorrectionMutation.isPending} onChange={(event) => setSelectedBookingIds((current) => event.target.checked ? [...new Set([...current, booking._id])] : current.filter((id) => id !== booking._id))} /></TableCell>}
                    <TableCell>{booking.event?.title || booking.eventTitle || booking.eventSnapshot?.title || "Deleted Event"}</TableCell>
                    <TableCell>{booking.ticketType || "-"}</TableCell>
                    {hornbillDateCorrection && <TableCell>{booking.selectedDate ? format(new Date(booking.selectedDate), 'MMM d, yyyy') : 'Not recorded'}</TableCell>}
                    <TableCell>{booking.quantity ?? "-"}</TableCell>
                    <TableCell>₹{booking.total ?? 0}</TableCell>
                    <TableCell><Badge variant="outline">{booking.status || "Unknown"}</Badge></TableCell>
                    <TableCell><Badge variant={booking.bookingSource === "on-spot" || (!booking.bookingSource && !booking.paymentId) ? "outline" : "secondary"}>{booking.bookingSource === "on-spot" ? "On spot" : booking.bookingSource === "online" || booking.paymentId ? "Online" : "Manual"}</Badge></TableCell>
                    <TableCell>{booking.country || "-"}</TableCell>
                    <TableCell>{booking.state || "-"}</TableCell>
                    <TableCell>
                      {booking.paymentId ? <Badge variant="secondary">Online</Badge> : <Badge variant="outline">{booking.modeOfPayment || "Manual"}</Badge>}
                    </TableCell>
                    <TableCell>{booking.visitorType || "-"}</TableCell>
                    <TableCell>
                      <div>{booking.user?.name || "Guest"}</div>
                      <div className="text-xs text-muted-foreground">{booking.user?.email || ""}</div>
                    </TableCell>
                    <TableCell>{booking.bookedAt ? format(new Date(booking.bookedAt), "yyyy-MM-dd HH:mm") : "-"}</TableCell>
                    <TableCell>
                      <Button variant="destructive" size="sm" aria-label="Cancel pending booking" title="Cancel pending booking; paid or issued tickets are retained" disabled={cancelMutation.isPending} onClick={() => cancelBooking(booking._id)} className="h-8 w-8 p-0">
                        <X className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {!bookings.length && <div className="py-8 text-center text-sm text-gray-500">No bookings match the current filters.</div>}

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm text-muted-foreground">Page {page} of {totalPages}</span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Rows per page</span>
              <Select value={String(pageSize)} onValueChange={(value) => { setPageSize(Number(value)); setPage(1); }}>
                <SelectTrigger className="w-24"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="25">25</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" disabled={page <= 1 || bookingsQuery.isFetching} onClick={() => setPage((current) => current - 1)}>Previous</Button>
              <Button variant="outline" size="sm" disabled={page >= totalPages || bookingsQuery.isFetching} onClick={() => setPage((current) => current + 1)}>Next</Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  allLabel: string;
}) {
  const id = `ticket-filter-${label.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}><SelectValue placeholder={allLabel} /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}
