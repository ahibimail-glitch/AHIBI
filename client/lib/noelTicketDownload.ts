export function isNoelTicket(event: any) {
  return String(event?._id || event || "") === "6b22bdeea8c1de1286cc744c" || event?.title === "Noel Christmas Wonderland"
}
export async function downloadNoelTickets(bookingId: string, single = false) {
  const token = localStorage.getItem("token")
  if (!token) throw new Error("Please sign in to download your tickets.")
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/bookings/${encodeURIComponent(bookingId)}/noel-tickets${single ? "?single=1" : ""}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.message || "Unable to download your tickets. Please try again.")
  }
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement("a")
  link.href = url
  link.download = `noel-${single ? "ticket" : "tickets"}-${bookingId}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
