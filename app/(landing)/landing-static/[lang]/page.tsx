import { HomePage } from "@/components/home/HomePage"

/** Fail the build if anything here starts reading request data. */
export const dynamic = "error"

/** Anonymous `/`, served from cache. The header button starts as "sign in"; HomeClient's auth listener corrects it. */
export default function LandingStaticPage() {
  return <HomePage initialSignedIn={false} />
}
