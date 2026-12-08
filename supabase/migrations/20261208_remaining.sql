-- Dec 8, 2026: Agent Year, phases, alerts support. Additions only: no DROP statements.

-- "For cause" reasons (leaders only) on misses, and excusing a missed 1:1 prep.
alter table public.wig_commitments add column if not exists cause_reason text;
alter table public.one_on_ones add column if not exists action_cause_reason text;
alter table public.one_on_ones add column if not exists prep_cause boolean not null default false;
alter table public.one_on_ones add column if not exists prep_cause_reason text;

-- Whether a MOTIF nurture was with someone on the agent's initial list (FUB tag "[Agent Name] Initial List").
-- Empty for nurtures saved before this; those count as outside the list.
alter table public.nurtures add column if not exists on_initial_list boolean;

-- Phases: Phase 1 (focus: nurtures) until a leader unlocks Phase 2 and picks the focus.
-- prompt_at: the outside-the-initial-list nurture count at which leaders are next asked (250, then every 50).
create table if not exists public.agent_phases (
  agent_id uuid primary key references public.profiles(id) on delete cascade,
  phase smallint not null default 1 check (phase in (1, 2)),
  focus text check (focus in ('set', 'met', 'clients')),
  prompt_at integer not null default 250,
  unlocked_by uuid references public.profiles(id),
  unlocked_at timestamptz,
  -- A focus change (or back to Phase 1) waits for the 1st of next month.
  pending_phase smallint check (pending_phase in (1, 2)),
  pending_focus text check (pending_focus in ('set', 'met', 'clients')),
  pending_from date,
  updated_at timestamptz not null default now()
);
alter table public.agent_phases enable row level security;
create policy agent_phases_read on public.agent_phases for select to authenticated
  using (agent_id = auth.uid() or public.is_leader_or_admin());

-- New tables don't get the server's permissions automatically in this project.
grant select, insert, update, delete on public.agent_phases to service_role;
revoke all on public.agent_phases from anon;
