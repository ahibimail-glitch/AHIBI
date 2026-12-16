// The admin events endpoint is paginated. Load every page for local search and
// feature management so older approved events remain discoverable.
export async function fetchAllAdminEvents<T>(apiUrl: string, status: string, token: string): Promise<T[]> {
  const events: T[] = []
  let page = 1
  let pages = 1
  do {
    const params = new URLSearchParams({ status, page: String(page), limit: "100" })
    const response = await fetch(`${apiUrl}/api/admin/events?${params}`, {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      cache: "no-store",
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.message || "Failed to load events")
    }
    const body = await response.json()
    if (!Array.isArray(body?.data?.events)) throw new Error("Invalid event response")
    events.push(...body.data.events)
    pages = Math.max(1, Number(body.data.pagination?.pages) || 1)
    page += 1
  } while (page <= pages)
  return events
}
