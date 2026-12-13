import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

import {
  anonymousLandingLanguage,
  LANDING_STATIC_PREFIX,
  landingStaticPath,
} from "@/lib/landing-static"
import {
  UI_LANGUAGE_CHOSEN_COOKIE,
  UI_LANGUAGE_COOKIE,
} from "@/lib/resolve-initial-language"

import { getAuthCookieOptions } from "./cookieOptions"
import type { Database } from "./types"

function getKey() {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}

/** Private authenticated UI — never store in browser/shared-machine caches. */
const DASHBOARD_CACHE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
}

function applyDashboardCacheHeaders(
  response: NextResponse,
  pathname: string
): NextResponse {
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    for (const [key, value] of Object.entries(DASHBOARD_CACHE_HEADERS)) {
      response.headers.set(key, value)
    }
  }
  return response
}

/** Carry cookies the auth client set (refresh, sign-out) onto a redirect or rewrite. */
function copyCookies(from: NextResponse, to: NextResponse): NextResponse {
  from.cookies.getAll().forEach((cookie) => {
    to.cookies.set(cookie)
  })
  return to
}

/**
 * Anonymous GET / without ?signup= is served from the prerendered copy for the
 * visitor's language. Signed-in visitors and ?signup= keep the dynamic page.
 */
export function shouldServeStaticLanding(
  request: Pick<NextRequest, "method" | "nextUrl">,
  signedIn: boolean
): boolean {
  if (signedIn) return false
  if (request.method !== "GET" && request.method !== "HEAD") return false
  if (request.nextUrl.pathname !== "/") return false
  if (request.nextUrl.searchParams.has("signup")) return false
  return true
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    getKey(),
    {
      cookieOptions: getAuthCookieOptions(),
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const pathname = request.nextUrl.pathname

  // The prerendered copies are reachable only through the rewrite below.
  if (pathname === LANDING_STATIC_PREFIX || pathname.startsWith(`${LANDING_STATIC_PREFIX}/`)) {
    const homeUrl = request.nextUrl.clone()
    homeUrl.pathname = "/"
    homeUrl.search = ""
    return copyCookies(supabaseResponse, NextResponse.redirect(homeUrl))
  }

  if (shouldServeStaticLanding(request, Boolean(user))) {
    const lang = anonymousLandingLanguage({
      languageCookie: request.cookies.get(UI_LANGUAGE_COOKIE)?.value,
      chosenCookie: request.cookies.get(UI_LANGUAGE_CHOSEN_COOKIE)?.value,
      acceptLanguage: request.headers.get("accept-language"),
    })
    const staticUrl = request.nextUrl.clone()
    staticUrl.pathname = landingStaticPath(lang)
    return copyCookies(supabaseResponse, NextResponse.rewrite(staticUrl))
  }

  if (user && (pathname === "/login" || pathname === "/signup")) {
    const dashboardUrl = request.nextUrl.clone()
    dashboardUrl.pathname = "/dashboard"
    dashboardUrl.search = ""
    const redirectResponse = NextResponse.redirect(dashboardUrl)
    supabaseResponse.cookies.getAll().forEach(({ name, value }) => {
      redirectResponse.cookies.set(name, value)
    })
    return applyDashboardCacheHeaders(redirectResponse, dashboardUrl.pathname)
  }

  return applyDashboardCacheHeaders(supabaseResponse, pathname)
}

