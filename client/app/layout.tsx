import type React from "react"
import { Suspense } from "react"
import type { Metadata } from "next"
import Script from "next/script"
import "./globals.css"
import ChristmasAtmosphere from "@/components/ChristmasAtmosphere"
import ConditionalFloatingChat from "@/components/ConditionalFloatingChat"
import GoogleAnalytics from "@/components/GoogleAnalytics"
import { VenueAuthProvider } from "@/hooks/useVenueAuth"
import { Toaster } from "@/components/ui/sonner"
import { Toaster as HotToaster } from "react-hot-toast"

export const metadata: Metadata = {
  title: "Ahibi - Next-Gen Event Management",
  description:
    "Mobile-first ticketing and event management ecosystem for seamless event experiences",
  generator: "v0.dev",
  icons: {
    icon: [
      { url: "/favicon-512x512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className="font-sans">
        <VenueAuthProvider>
          <ChristmasAtmosphere />
          {children}
          <div style={{ position: "fixed", bottom: 24, right: 24, zIndex: 50 }}>
            <ConditionalFloatingChat />
          </div>

          {/* Razorpay */}
          <Script
            id="razorpay-checkout-js"
            src="https://checkout.razorpay.com/v1/checkout.js"
          />

          <Suspense fallback={null}>
            <GoogleAnalytics />
          </Suspense>

          {/* Meta Pixel */}
          <Script
            id="meta-pixel"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `
                !function(f,b,e,v,n,t,s)
                {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
                n.callMethod.apply(n,arguments):n.queue.push(arguments)};
                if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
                n.queue=[];t=b.createElement(e);t.async=!0;
                t.src=v;s=b.getElementsByTagName(e)[0];
                s.parentNode.insertBefore(t,s)}(window, document,'script',
                'https://connect.facebook.net/en_US/fbevents.js');
                fbq('init', '626872173187308');
                fbq('init', '2478287072697935');
                fbq('track', 'PageView');
              `,
            }}
          />
          <noscript>
            <img
              height="1"
              width="1"
              style={{ display: "none" }}
              src="https://www.facebook.com/tr?id=626872173187308&ev=PageView&noscript=1"
            />
            <img
              height="1"
              width="1"
              style={{ display: "none" }}
              src="https://www.facebook.com/tr?id=2478287072697935&ev=PageView&noscript=1"
              alt=""
            />
          </noscript>
        </VenueAuthProvider>
        <Toaster />
        <HotToaster position="top-right" />
      </body>
    </html>
  )
}
