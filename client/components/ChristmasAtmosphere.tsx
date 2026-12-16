"use client"

import { useEffect, useId, useState } from "react"
import { usePathname } from "next/navigation"
import styles from "./ChristmasAtmosphere.module.css"

const flakes = Array.from({ length: 38 }, (_, i) => ({
  left: `${(i * 37 + 7) % 100}%`,
  size: 2 + (i * 7 % 5),
  duration: 12 + (i * 11 % 17),
  delay: -(i * 13 % 29),
}))

function LightStrand({ width, count, mobile }: { width: number; count: number; mobile: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  const step = width / count
  const yAt = (x: number) => 4 + 12 * Math.abs(Math.sin(x / (width / 5) * Math.PI))
  const cable = Array.from({ length: 121 }, (_, i) => {
    const x = width * i / 120
    return `${i ? "L" : "M"}${x.toFixed(1)} ${yAt(x).toFixed(1)}`
  }).join(" ")
  return <svg className={mobile ? styles.mobileLights : styles.desktopLights} viewBox={`0 0 ${width} 52`} preserveAspectRatio="none">
    <defs>
      <radialGradient id={`${id}halo`}><stop stopColor="#ffd988" stopOpacity=".7"/><stop offset="1" stopColor="#ffb645" stopOpacity="0"/></radialGradient>
      <linearGradient id={`${id}glass`} x1="0" x2="1" y1="0" y2="1">
        <stop stopColor="#fff8cc"/><stop offset=".32" stopColor="#fbd47c"/><stop offset=".7" stopColor="#db8731"/><stop offset="1" stopColor="#995124"/>
      </linearGradient>
      <linearGradient id={`${id}metal`} x1="0" x2="1"><stop stopColor="#493b2c"/><stop offset=".45" stopColor="#a58a5d"/><stop offset="1" stopColor="#504334"/></linearGradient>
    </defs>
    <path d={cable} stroke="#3b352a" strokeWidth="2.8" fill="none" />
    <path d={cable} stroke="#897b60" strokeWidth=".8" fill="none" />
    {Array.from({ length: count }, (_, i) => {
      const x = step * (i + .5), y = yAt(x)
      return <g key={i} transform={`translate(${x} ${y}) rotate(${(i % 3 - 1) * 7})`}>
        <path d="M0 0 V5" stroke="#463b2c" strokeWidth="2"/>
        <ellipse className={styles.lightGlow} style={{ animationDelay: `-${(i % 7) * .6}s` }} cx="0" cy="18" rx="13" ry="17" fill={`url(#${id}halo)`}/>
        <rect x="-3.2" y="5" width="6.4" height="6" rx="1.3" fill={`url(#${id}metal)`}/>
        <path d="M-3 11 C-8 16 -5 23 0 27 C5 23 8 16 3 11Z" fill={`url(#${id}glass)`} stroke="#a96b31" strokeWidth=".7"/>
        <path d="M-1.4 13 L-1 20 L1 20 L1.5 13" fill="none" stroke="#fff7c6" strokeWidth="1.1"/>
        <path d="M-3 14 Q-5 17 -3 20" stroke="#fff" strokeOpacity=".75" strokeWidth="1.1" fill="none"/>
      </g>
    })}
  </svg>
}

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
      <div className={styles.lights}>
        <LightStrand width={1200} count={32} mobile={false} />
        <LightStrand width={420} count={13} mobile />
      </div>
      {flakes.map((flake, i) => <i key={i} className={styles.flake} style={{
        left: flake.left, width: flake.size, height: flake.size,
        animationDuration: `${flake.duration}s`, animationDelay: `${flake.delay}s`,
      }} />)}
    </div>}
    <button type="button" className={styles.toggle} onClick={toggle} aria-pressed={enabled} aria-label={enabled ? "Turn off Christmas effects" : "Turn on Christmas effects"} title={enabled ? "Turn off Christmas effects" : "Turn on Christmas effects"}>❄</button>
  </>
}
