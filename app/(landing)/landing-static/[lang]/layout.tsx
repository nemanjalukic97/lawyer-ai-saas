import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { RootShell } from "@/components/RootShell"
import { LANDING_STATIC_LANGS } from "@/lib/landing-static"
import { isSupportedUiLang } from "@/lib/resolve-initial-language"
import { rootMetadata } from "@/lib/root-metadata"

export const metadata: Metadata = rootMetadata

export const dynamicParams = false

export function generateStaticParams() {
  return LANDING_STATIC_LANGS.map((lang) => ({ lang }))
}

/**
 * Second root layout, for the prerendered landing copies only.
 * It reads no cookies or headers, so the page is static: one copy per language.
 * Signed-in visitors never reach it; the proxy sends them to the dynamic `/`.
 */
export default async function LandingStaticLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode
  params: Promise<{ lang: string }>
}>) {
  const { lang } = await params
  if (!isSupportedUiLang(lang)) notFound()
  return <RootShell initialLanguage={lang}>{children}</RootShell>
}
