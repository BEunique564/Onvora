import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";

export const dynamic = "force-dynamic";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://onvora-web.onrender.com";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "ONVORA — Connect. Procure. Grow.",
    template: "%s · ONVORA",
  },
  description:
    "ONVORA is an AI-assisted B2B procurement marketplace for Indian businesses. Post requirements, discover verified vendors, compare quotations, negotiate, award and track orders in one transparent workspace.",
  applicationName: "ONVORA",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "ONVORA", statusBarStyle: "default" },
  formatDetection: { telephone: false, email: false, address: false },
  keywords: ["B2B procurement", "RFQ", "RFP", "vendor marketplace", "India sourcing", "quotation comparison", "ONVORA"],
  openGraph: {
    title: "ONVORA — Connect. Procure. Grow.",
    description:
      "Smarter procurement for a stronger business. Post requirements, compare quotations and manage orders with AI assistance you can verify.",
    siteName: "ONVORA",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "ONVORA — Connect. Procure. Grow.",
    description: "AI-assisted B2B procurement marketplace for Indian businesses.",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f4f6fa",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Sora:wght@500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
