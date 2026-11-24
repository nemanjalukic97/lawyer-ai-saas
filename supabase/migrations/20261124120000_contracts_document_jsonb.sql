-- Typed contract document, stored at generation time.
-- The wizard (/dashboard/contracts) now generates a structured document
-- (lib/contractDocument.ts). Structure that is not stored when the contract is
-- made cannot be recovered later, so it gets its own column.
--
-- Additive and nullable. No backfill: existing rows keep NULL and the detail
-- panes fall back to the text in `content`. No RLS change: the existing
-- policies on public.contracts cover a new column.
-- Written for Nemanja to run. Do not apply from the agent.
-- Apply before deploying the code that writes it, or saving from the wizard fails.

ALTER TABLE public.contracts
  ADD COLUMN IF NOT EXISTS document jsonb NULL;

COMMENT ON COLUMN public.contracts.document IS
  'Typed contract (StoredContractDocument v1: language, document, amounts, courtVenue). NULL for contracts generated before 2026-11.';
