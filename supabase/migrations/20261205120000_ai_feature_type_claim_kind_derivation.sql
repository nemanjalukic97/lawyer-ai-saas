-- Extend ai_feature_type for the prediction form's claim-kind derivation
-- (app/api/ai/claim-kind). Each call is logged in usage_stats so its cost is
-- visible; /api/ai leaves this feature out of the daily cap count.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'ai_feature_type'
      AND e.enumlabel = 'claim_kind_derivation'
  ) THEN
    ALTER TYPE public.ai_feature_type ADD VALUE 'claim_kind_derivation';
  END IF;
END $$;
