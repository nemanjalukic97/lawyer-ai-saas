-- At most one alert email per key per interval, across all server instances
-- (lib/email/openaiAlert.ts). claim returns the claim's time when the caller
-- may send, NULL when an earlier claim is younger than the interval. release
-- gives a claim back after a failed send.
CREATE TABLE IF NOT EXISTS public.service_alerts (
  key text PRIMARY KEY,
  claimed_at timestamptz NOT NULL
);
ALTER TABLE public.service_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.service_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.service_alerts TO service_role;

CREATE OR REPLACE FUNCTION public.claim_service_alert(p_key text, p_interval_seconds integer)
 RETURNS timestamptz
 LANGUAGE sql
 SET search_path = ''
AS $function$
  INSERT INTO public.service_alerts AS s (key, claimed_at)
  VALUES (p_key, clock_timestamp())
  ON CONFLICT (key) DO UPDATE SET claimed_at = excluded.claimed_at
    WHERE s.claimed_at <= excluded.claimed_at - make_interval(secs => p_interval_seconds)
  RETURNING claimed_at
$function$;

CREATE OR REPLACE FUNCTION public.release_service_alert(p_key text, p_claimed_at timestamptz)
 RETURNS void
 LANGUAGE sql
 SET search_path = ''
AS $function$
  DELETE FROM public.service_alerts WHERE key = p_key AND claimed_at = p_claimed_at
$function$;

REVOKE ALL ON FUNCTION public.claim_service_alert(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_service_alert(text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_service_alert(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_service_alert(text, timestamptz) TO service_role;
