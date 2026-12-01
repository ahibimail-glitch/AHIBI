import Image from "next/image";
import Link from "next/link";

const HORNBILL_MERCH_BANNER = "/hornbill-merch/hornbill-festival-official-merch-2026.jpg";

export default function HornbillMerchPromo() {
  return (
    <section aria-label="Hornbill Festival official merchandise" className="w-full bg-white">
      <div className="mx-auto max-w-screen-2xl px-3 py-4 sm:px-4 sm:py-6">
        <Link
          href="/hornbill-merch-store"
          aria-label="Shop Hornbill Festival official merchandise"
          className="block overflow-hidden rounded-xl shadow-sm transition-shadow hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          <Image
            src={HORNBILL_MERCH_BANNER}
            alt="Hornbill Festival official merchandise 2026 — shop now"
            width={1920}
            height={1080}
            sizes="(max-width: 767px) 100vw, 96vw"
            className="block h-auto w-full"
          />
        </Link>
      </div>
    </section>
  );
}
