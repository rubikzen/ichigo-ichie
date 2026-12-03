-- Additive only: preserve the provider request identity across network failures.
alter table public.orders
  add column if not exists stripe_checkout_attempt_id uuid,
  add column if not exists stripe_checkout_attempt_expires_at bigint,
  add column if not exists stripe_checkout_attempt_previous_session_id text;
