-- Dec 10, 2026: "Who to call today" outcomes. Additions only.
-- One row each time an agent logs what happened with a person from the card.
-- Logged people drop off the card until the next day.
create table if not exists public.call_signal_log (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.profiles(id) on delete cascade,
  fub_person_id bigint not null,
  day date not null,
  tag text,
  outcome text not null check (outcome in ('nurture', 'appointment', 'talked', 'no_answer')),
  deal_created boolean,
  created_at timestamptz not null default now()
);
create index if not exists call_signal_log_agent_day on public.call_signal_log (agent_id, day);
alter table public.call_signal_log enable row level security;
create policy call_signal_log_read on public.call_signal_log for select to authenticated
  using (agent_id = auth.uid() or public.is_leader_or_admin());
grant select, insert, update, delete on public.call_signal_log to service_role;
revoke all on public.call_signal_log from anon;
