"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, Check, MapPin, Tent, Ticket } from "lucide-react";
import Navbar from "@/app/Navbar";
import Footer from "@/app/Footer";

type PublicEvent = { _id: string; title?: string; slug?: string };
const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

const programme = [
  { date: "27 December", day: "Day 1", items: ["Opening ceremony", "Open Solo Dance Competition", "Open Solo Singing Competition", "Followed by DJ"] },
  { date: "28 December", day: "Day 2", items: ["Arm Wrestling Competition", "Mr. Euphoria 2026 (Bodybuilding)", "Followed by DJ"] },
  { date: "29 December", day: "Day 3", items: ["Cosplay Competition", "Tug of War", "Miss Euphoria 2026", "Followed by DJ"] },
];

export default function EuphoriaFestivalLanding() {
  const [eventId, setEventId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/api/events?search=Euphoria&limit=100&page=1`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        const events: PublicEvent[] = Array.isArray(payload?.data?.events)
          ? payload.data.events
          : Array.isArray(payload?.events)
            ? payload.events
            : [];
        const festival = events.find((event) => {
          const label = `${event.title || ""} ${event.slug || ""}`.toLowerCase();
          return label.includes("euphoria") && label.includes("2026");
        });
        if (active) setEventId(festival?._id || null);
      })
      .catch(() => {
        if (active) setEventId(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const bookingHref = "/euphoria-festival-2026/book";

  return (
    <main className="euphoria-page">
      <Navbar />
      <section className="euphoria-hero" aria-labelledby="euphoria-title">
        <div className="hero-inner">
          <div className="hero-copy">
            <span className="eyebrow">NOVA ENTERTAINMENT NAGALAND · FIRST EDITION</span>
            <h1 id="euphoria-title">Euphoria<br /><em>Festival 2026</em></h1>
            <p className="hero-subtitle">Music / Culture / Competition</p>
            <div className="hero-facts">
              <p><CalendarDays size={20} /> 27–29 December 2026</p>
              <p><MapPin size={20} /> Avora Resort, Seitheke Basa, Chümoukedima</p>
            </div>
            <div className="hero-actions">
              <a className="primary" href="#passes">Tickets & camping <ArrowRight size={17} /></a>
              <a className="secondary" href="#programme">View programme</a>
            </div>
          </div>
          <img className="main-poster" src="/euphoria/festival-2026.webp" alt="Euphoria Festival 2026 official poster with the three-day programme" fetchPriority="high" />
        </div>
      </section>

      <section className="programme" id="programme">
        <div className="section-heading">
          <span className="eyebrow">27–29 DECEMBER</span>
          <h2>Festival programme</h2>
        </div>
        <div className="day-grid">
          {programme.map((day) => (
            <article className="day-card" key={day.day}>
              <span className="eyebrow">{day.day}</span>
              <h3>{day.date}</h3>
              <ul>{day.items.map((item) => <li key={item}><Check size={15} />{item}</li>)}</ul>
            </article>
          ))}
        </div>
        <article className="feature-row dance-feature">
          <img src="/euphoria/dance-day-1.jpg" alt="Open Solo Dance Competition poster, 27 December at 5 PM" loading="lazy" />
          <div>
            <span className="eyebrow">DAY 1 · COMPETITION SPOTLIGHT</span>
            <h3>Open Solo Dance Competition</h3>
            <p>27 December 2026 · 5 PM onwards</p>
            <p>Avora Resort, Seitheke Basa, Chümoukedima</p>
            <a className="text-link" href="#passes">Explore passes <ArrowRight size={16} /></a>
          </div>
        </article>
      </section>

      <section className="euphoria-pricing" id="passes">
        <div className="euphoria-section-heading">
          <span className="euphoria-eyebrow">CHOOSE YOUR FESTIVAL EXPERIENCE</span>
          <h2>Tickets & camping</h2>
          <p>Two-day passes cover consecutive days. Camping can be booked with or without a tent.</p>
        </div>
        <div className="euphoria-cards">
          <article className="euphoria-card euphoria-ticket-card">
            <div className="euphoria-card-icon"><Ticket size={20} /></div>
            <p className="euphoria-card-label">FESTIVAL ENTRY</p>
            <h3>Day passes</h3>
            <div className="euphoria-price-list">
              <div><span>1 day</span><strong>₹200</strong></div>
              <div><span>2 consecutive days</span><strong>₹400</strong></div>
              <div><span>All 3 days</span><strong>₹600</strong></div>
            </div>
            <p className="euphoria-card-note">Entry pass per person</p>
            <Link href={bookingHref} className="euphoria-card-link">Book now <ArrowRight size={16} /></Link>
          </article>

          <article className="euphoria-card">
            <div className="euphoria-card-icon"><Tent size={20} /></div>
            <p className="euphoria-card-label">SLEEP UNDER THE STARS</p>
            <h3>Camping without a tent</h3>
            <div className="euphoria-price-list">
              <div><span>Per person, per night</span><strong>₹500</strong></div>
            </div>
            <p className="euphoria-card-note">Choose one, two or three nights. Festival entry is priced separately.</p>
            <div className="euphoria-included"><Check size={15} /> No tent booking required</div>
          </article>

          <article className="euphoria-card euphoria-tent-card">
            <div className="euphoria-card-icon"><Tent size={20} /></div>
            <p className="euphoria-card-label">TENT CAMPING</p>
            <h3>Book a tent</h3>
            <div className="euphoria-price-list">
              <div><span>1 night · per person</span><strong>₹1,500</strong></div>
              <div><span>2 nights · per person</span><strong>₹2,000</strong></div>
              <div><span>3 nights · per person</span><strong>₹3,000</strong></div>
            </div>
            <p className="euphoria-card-note">Priced per person for the selected duration. Festival entry is priced separately.</p>
            <Link href={bookingHref} className="euphoria-card-link">Book now <ArrowRight size={16} /></Link>
          </article>
        </div>
        <p className="euphoria-capacity"><Tent size={16} /> Camping is limited to 1,000 people total — one shared cap across all camping options.</p>
        {!eventId && <p className="euphoria-booking-status" role="status">Online booking is being connected. You can view the festival listing on AHIBI.</p>}
      </section>


      <section className="venue-section">
        <article className="feature-row venue-feature">
          <div>
            <span className="eyebrow">FESTIVAL VENUE</span>
            <h2>Avora Resort</h2>
            <p><MapPin size={18} /> Seitheke Basa, Chümoukedima, Nagaland</p>
            <p>Home of Euphoria Festival, 27–29 December 2026.</p>
          </div>
          <img src="/euphoria/venue.webp" alt="Avora Resort and Homestay festival venue poster" loading="lazy" />
        </article>
      </section>
      <section className="bottom-cta">
        <span className="eyebrow">EUPHORIA FESTIVAL 2026</span>
        <h2>Join the festival</h2>
        <Link className="primary" href={bookingHref}>Book tickets & camping <ArrowRight size={17} /></Link>
      </section>
      <Footer />
      <style jsx>{`
        .euphoria-page{background:#f7f3ec;color:#211d1a;min-height:100vh}
        .euphoria-hero{background:radial-gradient(ellipse at 12% 75%,#3b1d17 0%,#171615 58%);color:#f6ead6;border-bottom:4px solid #c83b24}
        .hero-inner{max-width:1200px;margin:auto;display:grid;grid-template-columns:1fr minmax(270px,420px);gap:clamp(30px,6vw,100px);align-items:center;padding:38px clamp(22px,5vw,70px)}
        .hero-copy{padding:18px 0}
        .eyebrow{display:block;font-size:11px;font-weight:850;letter-spacing:.15em;line-height:1.5;color:#a73320}
        .hero-copy .eyebrow,.bottom-cta .eyebrow{color:#f19c77}
        h1,h2,h3,p{margin:0}
        h1{font-size:clamp(52px,8vw,106px);font-weight:900;line-height:.88;letter-spacing:-.07em;text-transform:uppercase;margin:23px 0}
        h1 em{font-style:normal;color:#e34a2b;font-size:.58em;letter-spacing:-.045em}
        .hero-subtitle{font-size:clamp(14px,2vw,21px);letter-spacing:.13em;text-transform:uppercase;font-weight:700;color:#d2bdab}
        .hero-facts{display:grid;gap:12px;margin:27px 0}
        .hero-facts p,.venue-feature p{display:flex;align-items:flex-start;gap:10px;line-height:1.5}
        .hero-facts :global(svg){color:#ef7851;flex:none}
        .hero-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
        .primary,.secondary{display:inline-flex;align-items:center;justify-content:center;gap:9px;border-radius:8px;padding:14px 18px;font-weight:800;text-decoration:none;font-size:14px}
        .primary{background:#c63720;color:white}.primary:hover{background:#a72d1a}
        .secondary{border:1px solid #aa9383;color:#f6ead6}.secondary:hover{background:#ffffff15}
        .main-poster{display:block;width:100%;max-height:620px;object-fit:contain;border-radius:10px;box-shadow:0 18px 50px #0007}
        .programme,.venue-section{max-width:1200px;margin:auto;padding:64px clamp(20px,5vw,64px)}
        .section-heading{margin-bottom:25px}
        h2{font-size:clamp(34px,5vw,58px);line-height:1.02;letter-spacing:-.055em;font-weight:850;margin:8px 0}
        h3{font-size:clamp(22px,2.8vw,31px);line-height:1.12;letter-spacing:-.035em;margin:8px 0}
        .day-grid,.euphoria-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
        .day-card,.euphoria-card{border:1px solid #e1d4c6;background:#fffaf3;border-radius:16px;padding:23px}
        .day-card{border-top:4px solid #c63720}
        .day-card ul{padding:0;list-style:none;margin:16px 0 0;display:grid;gap:11px}
        .day-card li{display:flex;align-items:flex-start;gap:8px;font-size:14px;line-height:1.45}
        .day-card :global(svg),.text-link{color:#a73320}.day-card :global(svg){flex:none;margin-top:3px}
        .feature-row{display:grid;grid-template-columns:minmax(150px,260px) 1fr;gap:clamp(22px,4vw,55px);align-items:center;background:#211d1a;color:#f6ead6;border-radius:18px;padding:clamp(18px,3vw,35px);margin-top:30px}
        .feature-row img{width:100%;height:auto;display:block;border-radius:9px}
        .feature-row .eyebrow,.feature-row .text-link{color:#f19c77}
        .feature-row p{line-height:1.6;margin:8px 0;color:#d9c9b7}
        .text-link,.euphoria-card-link{display:inline-flex;align-items:center;gap:8px;font-weight:800;text-decoration:none;margin-top:12px}
        .euphoria-pricing{background:#ece3d7;padding:60px clamp(20px,5vw,64px)}
        .euphoria-section-heading{text-align:center;max-width:680px;margin:0 auto 28px}
        .euphoria-section-heading p{line-height:1.6;color:#61554c}
        .euphoria-cards{max-width:1072px;margin:auto}
        .euphoria-card{display:flex;flex-direction:column;min-width:0}
        .euphoria-ticket-card{border-color:#c63720}
        .euphoria-tent-card{background:#211d1a;color:#f6ead6;border-color:#211d1a}
        .euphoria-card-icon{color:#b13220;margin-bottom:14px}
        .euphoria-card-label{font-size:10px;letter-spacing:.12em;font-weight:800;color:#a73320}
        .euphoria-tent-card .euphoria-card-label{color:#f19c77}
        .euphoria-price-list{margin:12px 0;display:grid}
        .euphoria-price-list>div{display:flex;justify-content:space-between;gap:8px;padding:11px 0;border-bottom:1px solid #92857755;font-size:14px}
        .euphoria-price-list strong{white-space:nowrap}
        .euphoria-card-note,.euphoria-included{font-size:12px;line-height:1.55;margin:8px 0}
        .euphoria-included,.euphoria-capacity{display:flex;align-items:center;gap:8px}
        .euphoria-card-link{color:#b13220}.euphoria-tent-card .euphoria-card-link{color:#f19c77}
        .euphoria-capacity,.euphoria-booking-status{font-size:12px;line-height:1.5;max-width:1072px;margin:18px auto 0}
        .venue-feature{grid-template-columns:1fr minmax(150px,260px);margin:0}
        .venue-section{padding-top:45px;padding-bottom:45px}
        .bottom-cta{background:#211d1a;color:#f6ead6;text-align:center;padding:48px 20px}
        .bottom-cta .primary{margin-top:18px}
        @media(max-width:760px){
          .hero-inner{grid-template-columns:1fr;gap:20px;padding:25px 18px}
          .hero-copy{padding:5px 0}
          .main-poster{max-width:420px;margin:auto;max-height:none}
          .hero-facts{margin:18px 0}
          .day-grid,.euphoria-cards{grid-template-columns:1fr}
          .programme,.venue-section{padding:36px 18px}
          .feature-row,.venue-feature{grid-template-columns:1fr}
          .feature-row img{max-width:320px;margin:auto}
          .venue-feature img{grid-row:2}
          .euphoria-pricing{padding:36px 18px}
        }
        @media(prefers-reduced-motion:reduce){*{scroll-behavior:auto}}
      `}</style>
    </main>
  );
}
