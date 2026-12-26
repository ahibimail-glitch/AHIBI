import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarDays, Armchair } from "lucide-react";

const posters = [
  {
    src: "/switch-arena-assets/switch-afterparty-band.webp",
    alt: "The Afterparty Band poster for Switch Arena New Year's Eve",
  },
  {
    src: "/switch-arena-assets/switch-live-performer.webp",
    alt: "Switch Arena New Year's Eve live performer poster",
  },
];

export default function SwitchArenaFeatured() {
  return (
    <section aria-label="Featured New Year's Eve table reservation" className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
      <div className="overflow-hidden rounded-[26px] border border-[#ead8c4] bg-[#fff9f2] shadow-[0_18px_55px_rgba(80,35,15,0.12)]">
        <div className="grid items-center gap-5 p-4 sm:p-6 md:grid-cols-[0.92fr_1.08fr] md:gap-8 md:p-8 lg:p-10">
          <div className="order-1">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#9e2416] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-white sm:text-xs">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ffc85a]" />
              Featured · New Year’s Eve
            </div>
            <p className="mt-4 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#9b2c1e] sm:text-sm">
              <CalendarDays className="h-4 w-4" /> Thursday, 31 December 2026
            </p>
            <h2 className="mt-2 max-w-xl text-3xl font-black leading-[1.02] tracking-[-0.045em] text-[#211b1b] sm:text-4xl lg:text-5xl">
              Switch Arena<br className="hidden sm:block" /> New Year’s Eve
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-6 text-[#5b4c47] sm:text-base">
              Welcome the New Year with The Afterparty Band and a night of live music at Old Hill Star Cinema, Dimapur.
            </p>
            <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold text-[#4b3933] sm:text-sm">
              <span className="rounded-full border border-[#ead8c4] bg-white/80 px-3 py-2">Show starts at 7 PM</span>
              <span className="rounded-full border border-[#ead8c4] bg-white/80 px-3 py-2">Table reservations only</span>
              <span className="rounded-full border border-[#ead8c4] bg-white/80 px-3 py-2">No walk-ins</span>
            </div>
            <p className="mt-4 text-xs text-[#74645d] sm:text-sm">A first on Ahibi: choose and reserve your New Year’s Eve table online in a few simple steps.</p>
            <Link href="/switch-arena-tables" className="group mt-5 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#9e2416] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-[#9e2416]/20 transition duration-200 hover:-translate-y-0.5 hover:bg-[#7f1c12] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#9e2416]/25">
              <Armchair className="h-4 w-4" /> Book your table <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
          <div className="order-2 grid grid-cols-2 gap-2.5 sm:gap-4">
            {posters.map((poster) => (
              <Link key={poster.src} href="/switch-arena-tables" aria-label="View Switch Arena table reservations" className="group relative block aspect-[3/4] overflow-hidden rounded-2xl border border-black/10 bg-[#f1e8dd] shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#9e2416]/30">
                <Image src={poster.src} alt={poster.alt} fill unoptimized sizes="(max-width: 640px) 44vw, (max-width: 1024px) 30vw, 250px" className="object-contain transition-transform duration-500 group-hover:scale-[1.025]" />
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
