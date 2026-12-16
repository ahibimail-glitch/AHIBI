"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import styles from "./ChristmasAtmosphere.module.css"

const flakes = Array.from({ length: 38 }, (_, i) => ({
  left: `${(i * 37 + 7) % 100}%`,
  size: 2 + (i * 7 % 5),
  duration: 12 + (i * 11 % 17),
  delay: -(i * 13 % 29),
}))

export default function ChristmasAtmosphere() {
  const pathname = usePathname() || "/"
  const [season, setSeason] = useState(false)
  const [enabled, setEnabled] = useState(true)
  useEffect(() => {
    const update = () => {
      const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
      setSeason(date >= "2026-12-16" && date <= "2026-12-25")
    }
    update()
    try { setEnabled(localStorage.getItem("ahibi-christmas-effects") !== "off") } catch {}
    const timer = window.setInterval(update, 60000)
    return () => window.clearInterval(timer)
  }, [])
  const privatePage = /^\/(admin|scanner|auth|login|register|checkout|payment|booking)(\/|$)/i.test(pathname) || pathname.includes("/checkout")
  if (!season || privatePage) return null
  const toggle = () => {
    setEnabled(value => {
      try { localStorage.setItem("ahibi-christmas-effects", value ? "off" : "on") } catch {}
      return !value
    })
  }
  return <>
    {enabled && <div className={styles.atmosphere} aria-hidden="true">
      <svg className={styles.corner} viewBox="0 0 220 90" fill="none">
        <path d="M-5 4 Q66 68 154 8 Q185 -8 225 1" stroke="#86652e" strokeWidth="2"/>
        {[18, 45, 75, 106, 138, 172, 203].map((x, i) => {
          const y = [20, 36, 40, 33, 19, 5, 1][i]
          return <g key={x}><path d={`M${x} ${y} v8`} stroke="#79602d" strokeWidth="2"/>
            <ellipse className={styles.bulb} style={{ animationDelay: `-${i * .7}s` }} cx={x} cy={y + 13} rx="4" ry="6" fill={i % 3 === 0 ? "#db4b42" : "#f8ca67"}/></g>
        })}
      </svg>
      {flakes.map((flake, i) => <i key={i} className={styles.flake} style={{
        left: flake.left, width: flake.size, height: flake.size,
        animationDuration: `${flake.duration}s`, animationDelay: `${flake.delay}s`,
      }} />)}
    </div>}
    <button type="button" className={styles.toggle} onClick={toggle} aria-pressed={enabled} aria-label={enabled ? "Turn off Christmas effects" : "Turn on Christmas effects"} title={enabled ? "Turn off Christmas effects" : "Turn on Christmas effects"}>❄</button>
  </>
}
