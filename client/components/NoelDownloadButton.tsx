"use client"
import { useState } from "react"
import { Download } from "lucide-react"
import { downloadNoelTickets } from "@/lib/noelTicketDownload"

export default function NoelDownloadButton({ bookingId }: { bookingId: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  return <div className="mt-4 text-center">
    <button type="button" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-[#164c3e] px-5 py-3 font-semibold text-white disabled:opacity-60"
      onClick={async () => {
        setBusy(true); setError("")
        try { await downloadNoelTickets(bookingId) }
        catch (e) { setError(e instanceof Error ? e.message : "Download failed.") }
        finally { setBusy(false) }
      }}>
      <Download size={18} /> {busy ? "Preparing PDF…" : "Download all tickets (PDF)"}
    </button>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </div>
}
