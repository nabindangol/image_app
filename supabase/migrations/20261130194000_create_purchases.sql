-- Paid access: one row per user who paid. Applied to project hrclhheibrdoqyzvyhpr on 2026-11-30
-- (as migrations create_purchases, grant_select_purchases, grant_service_role_purchases).
-- This project does not auto-grant table privileges, so the grants below are required.

create table public.purchases (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_session_id text not null unique,
  stripe_customer_id text,
  amount_total integer not null,
  currency text not null,
  paid_at timestamptz not null default now()
);
comment on table public.purchases is 'One row per user who paid for access. Written only by the stripe-webhook edge function (service role).';

alter table public.purchases enable row level security;
create policy "read own purchase" on public.purchases for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.purchases from anon;
revoke insert, update, delete, truncate, references, trigger on public.purchases from authenticated;
grant select on public.purchases to authenticated;
grant select, insert on public.purchases to service_role;
