import { Geist_Mono, PT_Sans } from "next/font/google"
import { Toaster } from "sonner"

import "@/app/globals.css"
import { AppFooter } from "@/components/AppFooter"
import { LanguageProvider } from "@/components/LanguageProvider"
import { SignupAttributionCapture } from "@/components/SignupAttributionCapture"
import { ThemeProvider } from "@/components/theme-provider"
import { ThemeSync } from "@/components/theme-sync"
import { htmlLangFromUiLang, type ResolvedUiLang } from "@/lib/resolve-initial-language"

const ptSans = PT_Sans({
  variable: "--font-pt-sans",
  subsets: ["latin", "latin-ext", "cyrillic"],
  weight: ["400", "700"],
  display: "swap",
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
})

/**
 * <html> and the providers, shared by both root layouts.
 * The dynamic layout resolves the language per request; the static landing
 * layout takes it from its [lang] segment.
 */
export function RootShell({
  initialLanguage,
  children,
}: {
  initialLanguage: ResolvedUiLang
  children: React.ReactNode
}) {
  return (
    <html lang={htmlLangFromUiLang(initialLanguage)} className="dark" suppressHydrationWarning>
      <body
        className={`${ptSans.variable} ${geistMono.variable} min-h-screen font-sans antialiased`}
        suppressHydrationWarning
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          forcedTheme="dark"
          enableSystem={false}
          storageKey="legantis-theme"
          disableTransitionOnChange
        >
          <ThemeSync />
          <SignupAttributionCapture />
          <LanguageProvider initialLanguage={initialLanguage}>
            <div className="flex min-h-screen flex-col">
              <div className="flex-1">{children}</div>
              <AppFooter />
            </div>
            <Toaster richColors position="top-center" />
          </LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
