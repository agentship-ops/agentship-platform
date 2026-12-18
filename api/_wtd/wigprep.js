// api/_wtd/wigprep.js
// WIG prep (Dec 18, 2026): reminders, the win that carries between WIG and 1:1 prep,
// and the year-to-date Leaderboard and Conversion Metrics shown at the end of a WIG.
//
// Rules (Melissa, Dec 18):
//   - Agents fill in their win, lesson and commitment before the WIG, until the leader presses Start WIG.
//   - Reminders go out at noon Eastern the day before and 7:00 AM Eastern the morning of, by bell,
//     email and phone, only to agents who haven't filled in all three. Skipping prep has no penalty.
//   - The WIG win and the 1:1 "One professional win" carry both ways when the 1:1 is within 7 days
//     after the WIG. A carried win only fills a blank box; it never overwrites anything.
//   - The Leaderboard has no sales volume or GCI. Conversion Metrics compare the group with the
//     Agentship standard; nurtures to appointments set counts only appointments set on a MOTIF nurture.

import { sb, addDays } from './core.js'
import { standardFor } from './board.js'
import { easternNow } from './oneonone.js'
import { notify } from './notify.js'
import { nextMeeting, membersOf } from './wig.js'

const CARRY_DAYS = 7
const dayLabel = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
export function timeLabel(t) {
  if (!t) return ''
  const [h, m] = String(t).split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
const filledIn = r => !!(r && r.win && r.lesson && r.commitment)

// ---------- Reminders ----------

// Runs hourly with the 1:1 reminder. Sends only at noon (the day before) and 7 AM (the morning of).
export async function remindWig() {
  const now = easternNow()
  const hour = now.slice(11, 13)
  const today = now.slice(0, 10)
  const kind = hour === '12' ? 'eve' : hour === '07' ? 'morning' : null
  if (!kind) return { skipped: 'Not a WIG reminder hour.' }
  const date = kind === 'eve' ? addDays(today, 1) : today
  const cohorts = await sb('cohorts?active=eq.true&select=*') || []
  let sent = 0
  for (const c of cohorts) {
    if (!c.start_date || date < c.start_date || nextMeeting(c, date) !== date) continue
    const [meeting] = await sb(`wig_meetings?cohort_id=eq.${c.id}&meeting_date=eq.${date}&select=started_at,cancelled`) || []
    if (meeting && (meeting.cancelled || meeting.started_at)) continue
    const members = await membersOf(c.id, today)
    if (!members.length) continue
    const [rows, done] = await Promise.all([
      sb(`wig_commitments?cohort_id=eq.${c.id}&meeting_date=eq.${date}&select=agent_id,win,lesson,commitment`),
      sb(`wig_prep_reminders?cohort_id=eq.${c.id}&meeting_date=eq.${date}&kind=eq.${kind}&select=agent_id`),
    ])
    const told = new Set((done || []).map(r => r.agent_id))
    const due = members.filter(m => !told.has(m.id) && !filledIn((rows || []).find(r => r.agent_id === m.id)))
    if (!due.length) continue
    const when = `${kind === 'eve' ? 'tomorrow' : 'today'}${c.wig_time ? ' at ' + timeLabel(c.wig_time) : ''}`
    const out = await notify(due.map(m => m.id), {
      actor: null,
      bell: { type: 'wig_prep_due', preview: `${c.name} is ${when} · add your win, lesson and commitment` },
      email: {
        subject: kind === 'eve' ? 'Your WIG prep for tomorrow' : 'WIG is today: finish your prep',
        title: kind === 'eve' ? 'Get ready for tomorrow’s WIG' : 'WIG is today',
        intro: `${c.name} is ${when}. Open Coaching, then WIG, and add your win, your lesson and your commitment before the WIG starts. Anything you leave blank, your leader fills in with you in front of the group.`,
        ctaLabel: 'Fill in my WIG prep',
      },
      push: { title: kind === 'eve' ? 'WIG prep for tomorrow' : 'WIG is today', body: 'Add your win, lesson and commitment in Coaching > WIG before it starts.' },
    })
    sent += out.told
    await sb('wig_prep_reminders?on_conflict=cohort_id,agent_id,meeting_date,kind', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(due.map(m => ({ cohort_id: c.id, agent_id: m.id, meeting_date: date, kind }))),
    })
  }
  return { sent, kind, date }
}

// ---------- Win carryover ----------

// The WIG an agent's 1:1 on `ooDate` pairs with: their group's latest meeting on or before it,
// no more than CARRY_DAYS earlier.
async function wigBefore(agentId, ooDate) {
  const mem = await sb(`cohort_members?agent_id=eq.${agentId}&left_at=is.null&select=cohort_id`) || []
  if (!mem.length) return null
  const cohorts = await sb(`cohorts?id=in.(${mem.map(m => m.cohort_id).join(',')})&active=eq.true&select=*`) || []
  const c = cohorts[0]
  if (!c || !c.start_date || ooDate < c.start_date) return null
  const step = 7 * (c.cadence_weeks || 1)
  let d = nextMeeting(c, ooDate)
  if (d > ooDate) d = addDays(d, -step)
  if (d < c.start_date || d < addDays(ooDate, -CARRY_DAYS)) return null
  return { cohort: c, date: d }
}

// WIG win saved: fill a blank "One professional win" on a 1:1 within 7 days after this WIG.
export async function winToOneOnOne(agentId, meetingDate, win) {
  if (!win) return
  const rows = await sb(`one_on_ones?agent_id=eq.${agentId}&status=eq.scheduled&submitted_at=is.null&meeting_date=gte.${meetingDate}&meeting_date=lte.${addDays(meetingDate, CARRY_DAYS)}&select=id,prep`) || []
  for (const o of rows) {
    if (o.prep && o.prep.winPro) continue
    await sb(`one_on_ones?id=eq.${o.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ prep: { ...(o.prep || {}), winPro: win } }) })
  }
}

// 1:1 "One professional win" saved: fill a blank WIG win, if that WIG hasn't started yet.
export async function winToWig(agentId, ooDate, win) {
  if (!win) return
  const w = await wigBefore(agentId, ooDate)
  if (!w) return
  const [meeting] = await sb(`wig_meetings?cohort_id=eq.${w.cohort.id}&meeting_date=eq.${w.date}&select=started_at,cancelled`) || []
  if (meeting && (meeting.started_at || meeting.cancelled)) return
  const [row] = await sb(`wig_commitments?cohort_id=eq.${w.cohort.id}&agent_id=eq.${agentId}&meeting_date=eq.${w.date}&select=win`) || []
  if (row && row.win) return
  await sb('wig_commitments?on_conflict=cohort_id,agent_id,meeting_date', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ cohort_id: w.cohort.id, agent_id: agentId, meeting_date: w.date, win, win_by: agentId, updated_at: new Date().toISOString() }),
  })
}

// A new 1:1 on `ooDate`: the WIG win to start its "One professional win" with, if any.
export async function wigWinFor(agentId, ooDate) {
  const w = await wigBefore(agentId, ooDate)
  if (!w) return null
  const [row] = await sb(`wig_commitments?cohort_id=eq.${w.cohort.id}&agent_id=eq.${agentId}&meeting_date=eq.${w.date}&select=win`) || []
  return (row && row.win) || null
}

// ---------- Leaderboard and Conversion Metrics ----------

// Year to date through `through`, for everyone in an Agentship group (Collective or Program),
// marking who is in `cohort`.
export async function wigStats(cohort, through) {
  const y0 = through.slice(0, 4) + '-01-01'
  const active = await sb('cohorts?active=eq.true&select=id') || []
  const [group, mem] = await Promise.all([
    membersOf(cohort.id, through),
    active.length ? sb(`cohort_members?cohort_id=in.(${active.map(c => c.id).join(',')})&left_at=is.null&select=agent_id`) : [],
  ])
  const ids = [...new Set([...(mem || []).map(m => m.agent_id), ...group.map(g => g.id)])]
  const people = ids.length ? await sb(`profiles?id=in.(${ids.join(',')})&select=id,first_name,last_name,division,fub_user_id`) || [] : []
  const inGroup = new Set(group.map(g => g.id))
  // Everyone in this group, plus agents in a division from the other groups.
  const agents = people.filter(p => inGroup.has(p.id) || ['collective', 'program'].includes(p.division))
  const aIds = agents.map(a => a.id)
  const fubIds = agents.filter(a => a.fub_user_id).map(a => a.fub_user_id)
  const [nurtures, deals, std] = await Promise.all([
    aIds.length ? sb(`nurtures?agent_id=in.(${aIds.join(',')})&nurture_date=gte.${y0}&nurture_date=lte.${through}&select=agent_id,outcome`) : [],
    fubIds.length ? sb(`leaderboard_deals?owner_fub_user_id=in.(${fubIds.join(',')})&or=(appt_set_date.gte.${y0},appt_met_date.gte.${y0},signed_date.gte.${y0},under_contract_date.gte.${y0},closed_date.gte.${y0})&select=owner_fub_user_id,appt_set_date,appt_met_date,signed_date,under_contract_date,closed_date`) : [],
    standardFor(cohort.division, through),
  ])
  const inYear = (d, f) => d[f] && d[f] >= y0 && d[f] <= through
  const rows = agents.map(a => {
    const n = (nurtures || []).filter(r => r.agent_id === a.id)
    const mine = a.fub_user_id ? (deals || []).filter(d => String(d.owner_fub_user_id) === String(a.fub_user_id)) : []
    return {
      id: a.id, name: a.first_name || '', last: a.last_name || '', inGroup: inGroup.has(a.id), linked: !!a.fub_user_id,
      n: n.length,
      na: n.filter(r => r.outcome === 'appointment_set').length,
      set: mine.filter(d => inYear(d, 'appt_set_date')).length,
      met: mine.filter(d => inYear(d, 'appt_met_date')).length,
      signed: mine.filter(d => inYear(d, 'signed_date')).length,
      uc: mine.filter(d => inYear(d, 'under_contract_date')).length,
      closed: mine.filter(d => inYear(d, 'closed_date')).length,
    }
  })
  const r = (std && std.rates) || {}
  return {
    year: y0.slice(0, 4), from: y0, through,
    standard: { nurture: Number(r.nurture) || 25, set: Number(r.set) || 50, met: Number(r.met) || 50, clients: Number(r.clients) || 75, uc: Number(r.uc) || 90 },
    rows,
  }
}
