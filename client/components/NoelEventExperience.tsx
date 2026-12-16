"use client"

import { useEffect, useState } from "react"
import { CalendarDays, Clock, MapPin, Share2, Ticket, Sparkles, Music, ShoppingBag } from "lucide-react"
import styles from "./NoelEventExperience.module.css"

type NoelEvent = {
  title: string; description: string; banner: string; mobileBanner?: string;
  activeDates?: string[]; ticketTypes: { price: number }[];
  location: { address: string; city: string };
}
const dateLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(new Date(date + "T12:00:00Z"))
function indiaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date())
  const value = (key: string) => parts.find(p => p.type === key)?.value
  return `${value("year")}-${value("month")}-${value("day")}`
}

export default function NoelEventExperience({ event, onBook, onShare }: {
  event: NoelEvent; onBook: (dates: string[]) => void; onShare: () => void
}) {
  const [today, setToday] = useState("")
  const [dates, setDates] = useState<string[]>([])
  useEffect(() => {
    const update = () => setToday(indiaToday())
    update()
    const timer = window.setInterval(update, 60000)
    return () => window.clearInterval(timer)
  }, [])
  const allDates = [...new Set((event.activeDates || []).map(d => d.slice(0, 10)))].sort()
  const available = allDates.filter(d => !today || d >= today)
  const selected = dates.filter(d => available.includes(d))
  const price = event.ticketTypes[0]?.price ?? 100
  const toggle = (d: string) => setDates(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d].sort())
  const range = allDates.length ? `${dateLabel(allDates[0], { day: "numeric", month: "short" })} – ${dateLabel(allDates[allDates.length - 1], { day: "numeric", month: "short", year: "numeric" })}` : "Dates to be announced"
  return <main className={styles.page}>
    <div className={styles.shell}>
      <div className={styles.topline}><span className={styles.eyebrow}><Sparkles size={15} /> Christmas celebration</span>
        <button type="button" className={styles.share} onClick={onShare}><Share2 size={16} /> Share</button></div>
      <h1 className={styles.title}>{event.title}</h1>
      <p className={styles.subtitle}>Experience the magic of Christmas in Sovima.</p>
      <div className={styles.art}>
        <picture>
          {event.mobileBanner && <source media="(max-width: 639px)" srcSet={event.mobileBanner} />}
          <img src={event.banner} alt="Noel Christmas Wonderland festival artwork" />
        </picture>
      </div>
      <div className={styles.content}>
        <section className={styles.about}>
          <div className={styles.facts}>
            <div><CalendarDays /><span><small>Dates</small><strong>{range}</strong></span></div>
            <div><Clock /><span><small>Daily opening</small><strong>4:00 PM onwards</strong></span></div>
            <div><MapPin /><span><small>Venue</small><strong>{event.location.address}</strong></span></div>
          </div>
          <h2>About the celebration</h2>
          <p>{event.description}</p>
          <div className={styles.highlights}>
            <span><ShoppingBag size={17} /> Festival stalls</span>
            <span><Music size={17} /> Live performances</span>
          </div>
          <p className={styles.organizer}>Organized by <strong>Sovima Sports Club</strong></p>
        </section>
        <section className={styles.booking} aria-labelledby="noel-booking-title">
          <div className={styles.price}><Ticket size={21} /><strong>₹{price}</strong><span>per person / day</span></div>
          <h2 id="noel-booking-title">Choose your dates</h2>
          <p>Select one or more days. Choose the number of people at checkout.</p>
          <div className={styles.days}>
            {allDates.map(d => <button type="button" key={d} disabled={!available.includes(d)}
              aria-pressed={selected.includes(d)} onClick={() => toggle(d)} className={selected.includes(d) ? styles.chosen : ""}>
              <small>{dateLabel(d, { weekday: "short" })}</small><strong>{dateLabel(d, { day: "numeric", month: "short" })}</strong>
            </button>)}
          </div>
          <div className={styles.actions}>
            <button type="button" disabled={!available.length} onClick={() => setDates(selected.length === available.length ? [] : available)}>
              {selected.length === available.length && available.length ? "Clear dates" : "Select all days"}
            </button>
            <span>{selected.length} day{selected.length === 1 ? "" : "s"} selected</span>
          </div>
          <button className={styles.cta} type="button" disabled={!selected.length} onClick={() => onBook(selected)}>
            Continue to tickets
          </button>
          <p className={styles.note}>Each person receives a scannable ticket for each selected day.</p>
        </section>
      </div>
    </div>
  </main>
}
