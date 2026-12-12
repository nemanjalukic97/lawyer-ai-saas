import type { SupabaseClient } from "@supabase/supabase-js"

import type { Database } from "@/lib/supabase/types"
import {
  logOnboardingEventNow,
  type OnboardingEventInput,
} from "./logOnboardingEvent"

/** The shape of Next's `after()`: run a task once the response has been sent. */
export type ScheduleAfterResponse = (task: () => Promise<void>) => void

/**
 * Write an onboarding event after the response, so the caller does not wait.
 * Server-only: pass `after` from "next/server" as `schedule` (on Vercel it
 * keeps the function alive until the write finishes). Nothing here can throw
 * into the caller: a failed insert or a failed registration is swallowed.
 */
export function scheduleOnboardingEvent(
  schedule: ScheduleAfterResponse,
  supabase: SupabaseClient<Database, any, any, any>,
  input: OnboardingEventInput,
  userId?: string,
): void {
  try {
    schedule(async () => {
      try {
        await logOnboardingEventNow(supabase, input, userId)
      } catch {
        // must never surface: the log row is not part of the action
      }
    })
  } catch {
    // must never block or fail the primary action
  }
}
