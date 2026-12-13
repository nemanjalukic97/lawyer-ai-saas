import type { Metadata } from "next"

import { RootShell } from "@/components/RootShell"
import { rootMetadata } from "@/lib/root-metadata"
import { resolveRequestUiLanguage } from "@/lib/resolve-request-language"

export const metadata: Metadata = rootMetadata

/**
 * Root layout for every page except the static landing copies.
 * Reads cookies, Accept-Language and the profile, so these pages render per request.
 * Anonymous GET / is rewritten by the proxy to app/(landing)/landing-static/[lang].
 */
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const initialLanguage = await resolveRequestUiLanguage()
  return <RootShell initialLanguage={initialLanguage}>{children}</RootShell>
}
