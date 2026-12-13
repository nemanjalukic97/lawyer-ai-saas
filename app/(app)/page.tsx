import { HomePage } from "@/components/home/HomePage"
import { createClient } from "@/lib/supabase/server"

type HomePageProps = {
  searchParams?: Promise<{
    signup?: string
  }>
}

/**
 * Dynamic `/`: signed-in visitors and `?signup=` requests.
 * Anonymous visitors without `?signup=` are rewritten by the proxy to
 * app/(landing)/landing-static/[lang], which is prerendered per language.
 */
export default async function Home({ searchParams }: HomePageProps) {
  const params = await searchParams
  const signupStatus = params?.signup

  const supabase = await createClient()
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const initialSignedIn = Boolean(session?.user)

  return <HomePage signupStatus={signupStatus} initialSignedIn={initialSignedIn} />
}
