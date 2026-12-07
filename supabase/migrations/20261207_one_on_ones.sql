-- 1:1s (Phase 3 of Win the Day). Additions only: no DROP statements.
-- The leader picks each date. Prep is due 8:00 PM Eastern the night before.
-- Prep not submitted by then means the 1:1 is cancelled and counts as a miss.
-- Every write goes through /api/wig with the service role, which checks who may do what.

create table if not exists public.one_on_ones (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.profiles(id) on delete cascade,
  leader_id uuid references public.profiles(id),
  meeting_date date not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'held', 'cancelled')),
  cancel_reason text,                      -- 'not_prepared' or free text when a leader calls it off
  prep jsonb not null default '{}'::jsonb, -- the agent's answers: wins, gratitude, challenge, overcome, support
  picks jsonb not null default '[]'::jsonb,-- next 4 clients (A/B) and expected under contract, each tied to a FUB deal
  snapshot jsonb,                          -- financial goals and lists frozen when the agent submits
  submitted_at timestamptz,
  reminded_at timestamptz,                 -- the noon reminder went out
  action text,                             -- the one action agreed at this 1:1
  action_result text check (action_result in ('done', 'missed', 'cause')), -- marked at the next 1:1
  action_result_by uuid references public.profiles(id),
  leader_notes text,
  notes_shared boolean not null default false,
  held_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent_id, meeting_date)
);
create index if not exists one_on_ones_agent_idx on public.one_on_ones (agent_id, meeting_date);

alter table public.one_on_ones enable row level security;
create policy one_on_ones_read on public.one_on_ones for select to authenticated
  using (public.is_leader_or_admin());   -- agents read theirs through the API, which hides private notes

-- New tables here don't get the server's permissions automatically (see WIG, Dec 7).
grant select, insert, update, delete on public.one_on_ones to service_role;
revoke all on public.one_on_ones from anon;

-- Noon reminder for unsubmitted prep: the API checks every hour and only sends at noon Eastern.
-- (Scheduled separately with cron.schedule; see the 1:1 notes in the project.)
