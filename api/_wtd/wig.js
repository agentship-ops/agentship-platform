// api/_wtd/wig.js
// WIG meetings: the schedule, each agent's six numbers, commitments and commitment status.
import { sb, addDays, dow, planMonth } from './core.js'
import { standardFor, planFor } from './board.js'
import { easternNow, oneOnOneItems, stateOf } from './oneonone.js'

export const SEATS = 12            // a group splits at 13
export const RISK_WEEKS = 6        // commitment status looks back this far
export const WATCH_AT = 2          // misses in RISK_WEEKS that mean Watch
export const RISK_AT = 3           // misses in RISK_WEEKS that mean at risk of a PIP

const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000)

// ---------- Schedule ----------

// Every meeting date for a group from its first meeting through `until`.
export function meetingDates(cohort, until) {
  const step = 7 * (cohort.cadence_weeks || 1)
  const out = []
  for (let d = cohort.start_date; d <= until; d = addDays(d, step)) out.push(d)
  return out
}

// The meeting a date belongs to: that day if it's a meeting day, otherwise the next one.
export function nextMeeting(cohort, today) {
  if (today <= cohort.start_date) return cohort.start_date
  const step = 7 * (cohort.cadence_weeks || 1)
  const k = Math.ceil(daysBetween(cohort.start_date, today) / step)
  return addDays(cohort.start_date, k * step)
}

export function cadenceLabel(cohort) {
  const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dow(cohort.start_date)]
  return (cohort.cadence_weeks || 1) === 1 ? `Every ${day}` : `Every other ${day}`
}

// ---------- Numbers ----------

// Weekdays (Mon to Fri) from `from` through `to`, inclusive.
function weekdays(from, to) {
  let n = 0
  for (let d = from; d <= to; d = addDays(d, 1)) { const w = dow(d); if (w >= 1 && w <= 5) n++ }
  return n
}

export const NUMBERS = [
  ['n', 'Nurtures'], ['set', 'Appts set'], ['met', 'Gone on'], ['taken', 'Taken'], ['uc', 'Under contract'], ['closed', 'Closed'],
]

// Month-to-date numbers through `through`, with the target to date for each.
// Weekly numbers (nurtures, set, gone on) build up each weekday; monthly ones are the whole month's target.
// Each target is the standard, or the agent's plan if the plan is higher.
export async function sixNumbers(members, through) {
  const m0 = through.slice(0, 7) + '-01'
  const year = Number(through.slice(0, 4))
  const ids = members.map(m => m.id)
  const fubIds = members.filter(m => m.fub_user_id).map(m => m.fub_user_id)
  const [nurtures, deals, plans, stds, phases] = await Promise.all([
    ids.length ? sb(`nurtures?agent_id=in.(${ids.join(',')})&nurture_date=gte.${m0}&nurture_date=lte.${through}&select=agent_id`) : [],
    fubIds.length ? sb(`leaderboard_deals?owner_fub_user_id=in.(${fubIds.join(',')})&or=(appt_set_date.gte.${m0},appt_met_date.gte.${m0},signed_date.gte.${m0},under_contract_date.gte.${m0},closed_date.gte.${m0})&select=owner_fub_user_id,appt_set_date,appt_met_date,signed_date,under_contract_date,closed_date`) : [],
    Promise.all(members.map(m => planFor(m.id, year))),
    Promise.all([...new Set(members.map(m => m.division || 'collective'))].map(async d => [d, await standardFor(d, through)])),
    ids.length ? sb(`agent_phases?agent_id=in.(${ids.join(',')})&select=agent_id,phase,pending_phase,pending_from`) : [],
  ])
  const stdBy = Object.fromEntries(stds)
  const days = weekdays(m0, through)
  const inRange = (d, f) => d[f] && d[f] >= m0 && d[f] <= through

  const out = {}
  members.forEach((m, i) => {
    const std = stdBy[m.division || 'collective'] || {}
    const t = (plans[i] && plans[i].targets) || {}
    const weekly = (stdWeek, key) => Math.ceil((Math.max(stdWeek || 0, Number(t[key] && t[key].weekly) || 0) / 5) * days)
    const monthly = (stdMonth, key) => Math.max(stdMonth || 0, planMonth(plans[i], key, through))
    const mine = (deals || []).filter(d => String(d.owner_fub_user_id) === String(m.fub_user_id))
    out[m.id] = {
      linked: !!m.fub_user_id,
      n: { v: (nurtures || []).filter(r => r.agent_id === m.id).length, t: weekly(std.nurtures_per_week || 15, 'nurture') },
      set: { v: mine.filter(d => inRange(d, 'appt_set_date')).length, t: weekly(std.appts_set_per_week || 4, 'set') },
      met: { v: mine.filter(d => inRange(d, 'appt_met_date')).length, t: weekly(std.appts_held_per_week || 2, 'met') },
      // Phase 2 agents carry the higher clients-taken floor.
      taken: { v: mine.filter(d => inRange(d, 'signed_date')).length, t: monthly((phases || []).some(p => p.agent_id === m.id && (p.pending_from && p.pending_from <= through ? p.pending_phase : p.phase) === 2) ? (std.taken_floor_phase2 || 3) : (std.taken_per_month_phase1 || 1), 'clients') },
      uc: { v: mine.filter(d => inRange(d, 'under_contract_date')).length, t: monthly(1, 'uc') },
      closed: { v: mine.filter(d => inRange(d, 'closed_date')).length, t: monthly(1, 'closed') },
    }
  })
  return { from: m0, through, numbers: out }
}

// ---------- Commitments ----------

// When a commitment comes due: the first meeting after it that wasn't called off.
function dueDate(c, cohort, cancelled) {
  const step = 7 * (cohort.cadence_weeks || 1)
  let d = addDays(c.meeting_date, step)
  for (let i = 0; i < 20 && cancelled.has(d); i++) d = addDays(d, step)
  return d
}

// Each commitment's state: done, missed, cause (missed for cause), open (not due yet)
// or unmarked (due and passed with no answer, which counts as missed).
export function commitmentStates(rows, cohort, cancelled, today) {
  return rows.filter(r => r.commitment).map(r => {
    const due = dueDate(r, cohort, cancelled)
    const state = r.result || (today > due ? 'unmarked' : 'open')
    return { ...r, due, state }
  })
}

// Commitment status over the last RISK_WEEKS. Missed for cause doesn't count.
export function statusOf(states, today) {
  const since = addDays(today, -7 * RISK_WEEKS)
  const recent = states.filter(s => s.due >= since && s.due <= today && s.state !== 'open')
  const misses = recent.filter(s => s.state === 'missed' || s.state === 'unmarked').length
  const kept = recent.filter(s => s.state === 'done').length
  const level = misses >= RISK_AT ? 'risk' : misses >= WATCH_AT ? 'watch' : 'ok'
  const label = level === 'risk' ? 'At risk of a PIP' : level === 'watch' ? 'Watch' : 'On track'
  return { misses, kept, decided: recent.length, level, label, weeks: RISK_WEEKS }
}

// ---------- Loading a group ----------

export async function cohortsFor(profile) {
  const all = await sb('cohorts?active=eq.true&select=*&order=name.asc') || []
  const isAdmin = profile.account_type === 'admin'
  return isAdmin ? all : all.filter(c => c.leader_id === profile.id)
}

export async function membersOf(cohortId, onDate) {
  const rows = await sb(`cohort_members?cohort_id=eq.${cohortId}&joined_at=lte.${onDate}&or=(left_at.is.null,left_at.gt.${onDate})&select=agent_id`) || []
  if (!rows.length) return []
  const people = await sb(`profiles?id=in.(${rows.map(r => r.agent_id).join(',')})&select=id,first_name,last_name,division,fub_user_id`) || []
  return people.sort((a, b) => (a.first_name || '').localeCompare(b.first_name || '') || (a.last_name || '').localeCompare(b.last_name || ''))
}

// Everything one meeting needs, for the leader's WIG and the agent's view.
export async function meetingBoard(cohort, meetingDate, today) {
  const step = 7 * (cohort.cadence_weeks || 1)
  const now = easternNow()
  const [members, meetingRows, commitRows, leader] = await Promise.all([
    membersOf(cohort.id, meetingDate < today ? meetingDate : today),
    sb(`wig_meetings?cohort_id=eq.${cohort.id}&select=meeting_date,started_at,ended_at,cancelled,cancelled_reason`),
    sb(`wig_commitments?cohort_id=eq.${cohort.id}&meeting_date=gte.${addDays(meetingDate, -7 * (RISK_WEEKS + 6))}&select=*&order=meeting_date.asc`),
    cohort.leader_id ? sb(`profiles?id=eq.${cohort.leader_id}&select=first_name,last_name,zoom_link`) : [],
  ])
  const cancelled = new Set((meetingRows || []).filter(m => m.cancelled).map(m => m.meeting_date))
  const thisMeeting = (meetingRows || []).find(m => m.meeting_date === meetingDate) || null
  const through = meetingDate < today ? meetingDate : today
  const [six, ooRows] = await Promise.all([
    sixNumbers(members, through),
    members.length ? sb(`one_on_ones?agent_id=in.(${members.map(m => m.id).join(',')})&meeting_date=gte.${addDays(today, -7 * (RISK_WEEKS + 6))}&select=*`) : [],
  ])
  const all = commitmentStates(commitRows || [], cohort, cancelled, today)

  const rows = members.map(m => {
    const mine = all.filter(c => c.agent_id === m.id)
    const raw = (commitRows || []).find(c => c.agent_id === m.id && c.meeting_date === meetingDate) || {}
    // The commitment being answered at this meeting: the latest one made before it.
    const last = mine.filter(c => c.meeting_date < meetingDate).pop() || null
    return {
      id: m.id,
      name: `${m.first_name || ''} ${m.last_name || ''}`.trim(),
      first: m.first_name || '',
      division: m.division,
      numbers: six.numbers[m.id],
      last: last ? { meetingDate: last.meeting_date, text: last.commitment, result: last.result || null, state: last.state } : null,
      now: { win: raw.win || '', lesson: raw.lesson || '', commitment: raw.commitment || '' },
      // Which boxes the agent filled in themselves before the WIG (Dec 18, 2026).
      fromAgent: { win: !!raw.win && raw.win_by === m.id, lesson: !!raw.lesson && raw.lesson_by === m.id, commitment: !!raw.commitment && raw.commitment_by === m.id },
      causeReason: last ? last.cause_reason || '' : '',
      // Commitment status counts WIG commitments, 1:1 actions and 1:1 prep together.
      status: statusOf([...mine, ...oneOnOneItems((ooRows || []).filter(o => o.agent_id === m.id), now)], today),
    }
  })

  // Commitments kept over the group's last 4 meetings.
  const recentDates = meetingDates(cohort, meetingDate).filter(d => d < meetingDate && !cancelled.has(d)).slice(-4)
  const recent = all.filter(c => recentDates.includes(c.meeting_date) && c.state !== 'open')

  return {
    cohort: {
      id: cohort.id, name: cohort.name, division: cohort.division, cadence: cadenceLabel(cohort), cadenceWeeks: cohort.cadence_weeks || 1,
      leader: leader && leader[0] ? `${leader[0].first_name} ${leader[0].last_name}`.trim() : '',
      time: cohort.wig_time || null, minutes: cohort.wig_minutes || 30,
      zoom: (leader && leader[0] && leader[0].zoom_link) || '',
    },
    meeting: {
      date: meetingDate,
      previous: meetingDate > cohort.start_date ? addDays(meetingDate, -step) : null,
      next: addDays(meetingDate, step),
      isToday: meetingDate === today,
      upcoming: meetingDate > today,
      started: !!(thisMeeting && thisMeeting.started_at),
      ended: !!(thisMeeting && thisMeeting.ended_at),
      cancelled: !!(thisMeeting && thisMeeting.cancelled),
      cancelledReason: (thisMeeting && thisMeeting.cancelled_reason) || '',
      first: meetingDate === cohort.start_date,
    },
    range: { from: six.from, through: six.through },
    rows,
    flags: flagsFor(rows),
    health: {
      seats: members.length, of: SEATS,
      kept: recent.filter(c => c.state === 'done').length, keptOf: recent.length,
      ...oneOnOneHealth(ooRows || [], now, today),
      leaderTrigger: cohort.division === 'collective' ? 'Named at 8 agents' : null,
    },
    // Every meeting so far plus the next one, newest first, for the meeting dropdown.
    meetings: meetingDates(cohort, nextMeeting(cohort, today)).reverse().slice(0, 26)
      .map(d => ({ date: d, cancelled: cancelled.has(d) })),
  }
}

// 1:1s held vs cancelled for not being prepared, over the last 8 weeks.
function oneOnOneHealth(rows, now, today) {
  const since = addDays(today, -56)
  const recent = rows.filter(o => o.meeting_date >= since && o.meeting_date <= today)
  return {
    ooHeld: recent.filter(o => stateOf(o, now) === 'held').length,
    ooNotPrepared: recent.filter(o => stateOf(o, now) === 'not_prepared').length,
  }
}

// "Take to the 1:1": patterns the leader should raise one-on-one, not in the room.
export function flagsFor(rows) {
  const out = []
  for (const r of rows) {
    const x = r.numbers
    if (!x || !x.linked) { out.push({ who: r.first, text: 'Not linked to Follow Up Boss, so there are no numbers. Link the account before the WIG.' }); continue }
    if (x.met.v >= 2 && x.taken.v === 0) out.push({ who: r.first, text: `${x.met.v} appointments gone on this month, 0 clients taken. Diagnose the consultation.` })
    if (x.met.v > x.set.v) out.push({ who: r.first, text: `${x.met.v} gone on but ${x.set.v} set this month. Check the deal was created when the appointment was set.` })
    if (r.status.level !== 'ok') out.push({ who: r.first, text: `Commitments: ${r.status.misses} missed in the last ${r.status.weeks} weeks (${r.status.label}).` })
  }
  return out
}

// The commitment an agent is working on right now, for the Command Center box.
export async function currentCommitment(profile, today) {
  const [mem, oo] = await Promise.all([
    sb(`cohort_members?agent_id=eq.${profile.id}&left_at=is.null&select=cohort_id`),
    sb(`one_on_ones?agent_id=eq.${profile.id}&select=id,meeting_date,status,cancel_reason,submitted_at,action,action_result&order=meeting_date.desc&limit=12`),
  ])
  const now = easternNow()
  const held = (oo || []).find(o => o.status === 'held' && o.action)
  const upcoming = (oo || []).filter(o => o.meeting_date >= today && ['ready', 'not_yet'].includes(stateOf(o, now))).pop()
  const oneOnOne = {
    action: held && !held.action_result ? { text: held.action, madeAt: held.meeting_date } : null,
    next: upcoming ? { date: upcoming.meeting_date, ready: !!upcoming.submitted_at } : null,
  }
  if (!mem || !mem.length) return oneOnOne.action || oneOnOne.next ? { group: null, nextMeeting: null, commitment: null, oneOnOne } : null
  const cohorts = await sb(`cohorts?id=in.(${mem.map(m => m.cohort_id).join(',')})&active=eq.true&select=*`) || []
  const cohort = cohorts[0]
  if (!cohort) return oneOnOne.action || oneOnOne.next ? { group: null, nextMeeting: null, commitment: null, oneOnOne } : null
  const [rows, meetings] = await Promise.all([
    sb(`wig_commitments?agent_id=eq.${profile.id}&cohort_id=eq.${cohort.id}&commitment=not.is.null&meeting_date=lte.${today}&select=meeting_date,commitment,result&order=meeting_date.desc&limit=1`),
    sb(`wig_meetings?cohort_id=eq.${cohort.id}&cancelled=eq.true&select=meeting_date`),
  ])
  const c = rows && rows[0]
  const cancelled = new Set((meetings || []).map(m => m.meeting_date))
  const next = nextMeeting(cohort, today)
  return {
    oneOnOne,
    group: cohort.name,
    nextMeeting: next,
    commitment: c ? { text: c.commitment, madeAt: c.meeting_date, due: dueDate(c, cohort, cancelled), result: c.result || null } : null,
  }
}
