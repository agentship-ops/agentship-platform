-- The two WIG groups, set up Dec 7, 2026. Run after 20261207_wig.sql.
-- wig_day: 0 Sunday .. 6 Saturday. No meeting time is stored; the leader starts the meeting.
-- Leader for both: Kalie Williams. Liz stays a Collective member for now.

insert into public.cohorts (name, division, start_date, leader_id, wig_day, cadence_weeks, active)
select 'Program WIG', 'program', date '2026-12-15', 'b7690cf6-a36b-4da2-a10b-ebd809dace04', 2, 1, true
where not exists (select 1 from public.cohorts where name = 'Program WIG');

insert into public.cohorts (name, division, start_date, leader_id, wig_day, cadence_weeks, active)
select 'Collective WIG', 'collective', date '2026-12-16', 'b7690cf6-a36b-4da2-a10b-ebd809dace04', 3, 2, true
where not exists (select 1 from public.cohorts where name = 'Collective WIG');

-- Members: everyone whose profile division matches the group.
insert into public.cohort_members (cohort_id, agent_id, joined_at)
select c.id, p.id, date '2026-12-07'
from public.cohorts c
join public.profiles p on p.division = c.division
where c.name in ('Program WIG', 'Collective WIG')
  and not exists (select 1 from public.cohort_members m where m.cohort_id = c.id and m.agent_id = p.id);
