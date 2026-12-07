-- WIG meetings and commitments (Phase 2 of Win the Day).
-- Additions only: no DROP statements.
-- Every write goes through /api/wig with the service role, which checks who may do what.
-- People can read their own rows; leaders and admins can read everything.

-- How often a group meets: 1 = every week, 2 = every other week.
-- The first meeting is cohorts.start_date; later meetings fall every cadence_weeks after it.
alter table public.cohorts add column if not exists cadence_weeks smallint not null default 1;

-- One row per group per meeting that was started or called off.
-- A meeting with no row simply hasn't started yet.
create table if not exists public.wig_meetings (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid not null references public.cohorts(id) on delete cascade,
  meeting_date date not null,
  started_at timestamptz,
  started_by uuid references public.profiles(id),
  cancelled boolean not null default false,
  cancelled_reason text,
  created_at timestamptz not null default now(),
  unique (cohort_id, meeting_date)
);

-- One row per agent per meeting: the win, the lesson, the commitment made at that
-- meeting, and (marked at the next meeting) whether it was kept.
create table if not exists public.wig_commitments (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid not null references public.cohorts(id) on delete cascade,
  agent_id uuid not null references public.profiles(id) on delete cascade,
  meeting_date date not null,
  win text,
  lesson text,
  commitment text,
  commitment_by uuid references public.profiles(id),
  result text check (result in ('done', 'missed', 'cause')),
  result_by uuid references public.profiles(id),
  result_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cohort_id, agent_id, meeting_date)
);
create index if not exists wig_commitments_agent_idx on public.wig_commitments (agent_id, meeting_date);

alter table public.wig_meetings enable row level security;
alter table public.wig_commitments enable row level security;

create policy wig_meetings_read on public.wig_meetings for select to authenticated using (true);
create policy wig_commitments_read on public.wig_commitments for select to authenticated
  using (agent_id = auth.uid() or public.is_leader_or_admin());

-- Added after launch: new tables here don't get the server's permissions automatically,
-- so the API (service role) got "permission denied" until these grants were added.
grant select, insert, update, delete on public.wig_meetings to service_role;
grant select, insert, update, delete on public.wig_commitments to service_role;
revoke all on public.wig_meetings from anon;
revoke all on public.wig_commitments from anon;
