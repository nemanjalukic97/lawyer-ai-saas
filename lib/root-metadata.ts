import type { Metadata } from "next"

/** Shared by both root layouts: app/(app)/layout.tsx and the static landing layout. */
export const rootMetadata: Metadata = {
  metadataBase: new URL("https://www.legantis.app"),
  title: "Legantis | AI Legal Assistant for Balkan Lawyers",
  description:
    "Legantis is an AI legal assistant for lawyers in Bosnia & Herzegovina, Serbia, Croatia, Montenegro, and Slovenia. Contract drafting, case prediction, document analysis, legal research, and time tracking.",
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    apple: [{ url: "/logo.svg" }],
  },
  openGraph: {
    title: "Legantis | AI Legal Assistant for Balkan Lawyers",
    description:
      "AI-powered legal assistant for lawyers in Bosnia & Herzegovina, Serbia, Croatia, Montenegro and Slovenia.",
    url: "https://www.legantis.app",
    siteName: "Legantis",
    images: [
      {
        url: "https://www.legantis.app/og-image.png",
        width: 1200,
        height: 630,
        alt: "Legantis - AI Legal Assistant",
      },
    ],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Legantis | AI Legal Assistant for Balkan Lawyers",
    description:
      "AI-powered legal assistant for lawyers in Bosnia & Herzegovina, Serbia, Croatia, Montenegro and Slovenia.",
    images: ["https://www.legantis.app/og-image.png"],
  },
  keywords: [
    "AI pravni asistent",
    "advokat BiH",
    "advokat Srbija",
    "AI za advokate",
    "generisanje ugovora",
    "legal AI Balkans",
    "Legantis",
    "pravni softver",
    "ugovor AI",
    "NDA generator",
  ],
  authors: [{ name: "Legantis" }],
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
  alternates: {
    canonical: "https://www.legantis.app",
    languages: {
      sr: "https://www.legantis.app",
      bs: "https://www.legantis.app",
      hr: "https://www.legantis.app",
    },
  },
  verification: {
    google: "Y6f4WQUTKKD1_F5MxRzuz8UWs-W3AUpFjh84L3vTLSk",
  },
};
