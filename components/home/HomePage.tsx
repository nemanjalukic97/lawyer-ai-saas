import dynamic from "next/dynamic"

import { HomeClient } from "@/components/HomeClient"

const HomePositioningSection = dynamic(
  () => import("@/components/home/PositioningSection").then((m) => ({ default: m.HomePositioningSection })),
  { ssr: true }
)

const HomeHowItWorksSection = dynamic(
  () => import("@/components/home/HowItWorksSection").then((m) => ({ default: m.HomeHowItWorksSection })),
  { ssr: true }
)

const HomeFeaturesSection = dynamic(
  () => import("@/components/home/FeaturesSection").then((m) => ({ default: m.HomeFeaturesSection })),
  { ssr: true }
)

const HomePricingSection = dynamic(
  () => import("@/components/home/PricingSection").then((m) => ({ default: m.HomePricingSection })),
  { ssr: true }
)

const HomeFaqSection = dynamic(
  () => import("@/components/home/FaqSection").then((m) => ({ default: m.HomeFaqSection })),
  { ssr: true }
)

/** The landing page body, shared by the dynamic `/` and the static per-language copies. */
export function HomePage({
  signupStatus,
  initialSignedIn,
}: {
  signupStatus?: string
  initialSignedIn: boolean
}) {
  return (
    <HomeClient signupStatus={signupStatus} initialSignedIn={initialSignedIn}>
      <HomePositioningSection />
      <HomeHowItWorksSection />
      <HomeFeaturesSection />
      <HomePricingSection />
      <HomeFaqSection />
    </HomeClient>
  )
}
