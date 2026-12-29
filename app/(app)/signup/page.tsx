import { SignupPageClient } from "@/components/auth/SignupPageClient"

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>
}) {
  const { plan } = await searchParams

  return <SignupPageClient selectedPlanKey={plan ?? null} />
}
