// api/_wtd/oneonone-api.js
// The 1:1 requests, handled for /api/wig (every action starts with "oo").
//
//   GET  ?action=oo[&agent=<id>]                 the agent's 1:1 tab (leaders/admins can open any agent's, look-only)
//   GET  ?action=oo_leader&agent=<id>[&id=<1:1>]  the leader's 1:1 panel for one agent
//   GET  ?action=oo_roster                        next 1:1 and prep status for everyone the viewer can see (My Agents)
//   POST { action: 'oo_prep', id, prep, picks, submit }        agent saves or submits their prep (before the deadline).
//                                                              id 'draft' = early prep before a 1:1 is scheduled (saves only)
//   POST { action: 'oo_request' }                              agent asks their leader for a 1:1
// oo_schedule takes a time too (HH:MM, Eastern). Scheduling, moving and calling off a 1:1 email
// a calendar invite (or cancellation) to the agent and the leader. See calendar.js.
//   POST { action: 'oo_schedule', agentId, date, id? }         leader sets (or moves) a 1:1 date
//   POST { action: 'oo_cancel', id, reason }                   leader calls off a 1:1 (not counted as a miss)
//   POST { action: 'oo_update', id, action?, leaderNotes?, notesShared? }
//   POST { action: 'oo_mark_action', id, result }              leader marks the last action: done | missed | cause | null
//   POST { action: 'oo_held', id }                             leader marks the 1:1 held
// Scheduled (x-push-secret): POST ?action=oo_remind            hourly; at noon Eastern, remind anyone whose prep is due tonight

import { sb, addDays } from './core.js'
import { notify } from './notify.js'
import { buildIcs, sendInvite, timeLabel, dateLabel as dLabel, longDate, whereLabel } from './calendar.js'
import { standardFor, planFor } from './board.js'
import { cohortsFor, commitmentStates, statusOf, RISK_WEEKS } from './wig.js'
import { planFor as planOf } from './board.js'
import { phaseInfo, FIRST_PROMPT, PROMPT_EVERY, FOCUS, firstOfNextMonth } from './phase.js'
import { easternNow, prepDue, stateOf, STATE_LABEL, oneOnOneItems, prepFacts, picksNow, diagnosis, winsFor } from './oneonone.js'
import { winToWig, wigWinFor } from './wigprep.js'

function fail(status, message) { const e = new Error(message); e.status = status; return e }
const clip = (v, n = 600) => (v == null ? '' : String(v).trim().slice(0, n))
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '')
const fullName = p => `${p.first_name || ''} ${p.last_name || ''}`.trim()

// Agents a leader or admin can see. Admins: everyone. Leaders: members of the groups they lead.
async function visibleIds(profile) {
  if (profile.account_type === 'admin') {
    const all = await sb('profiles?or=(fub_user_id.not.is.null,division.not.is.null)&select=id') || []
    return new Set(all.map(p => p.id))
  }
  const groups = await cohortsFor(profile)
  if (!groups.length) return new Set()
  const mem = await sb(`cohort_members?cohort_id=in.(${groups.map(g => g.id).join(',')})&left_at=is.null&select=agent_id`) || []
  return new Set(mem.map(m => m.agent_id))
}
async function canSee(profile, agentId) {
  if (agentId === profile.id) return true
  if (!['leader', 'admin'].includes(profile.account_type)) return false
  return (await visibleIds(profile)).has(agentId)
}
async function canLead(profile, agentId) {
  if (profile.view_only || !['leader', 'admin'].includes(profile.account_type)) return false
  if (profile.account_type === 'admin') return true
  return (await visibleIds(profile)).has(agentId)
}
async function agentRow(id) {
  const [p] = await sb(`profiles?id=eq.${encodeURIComponent(id)}&select=id,first_name,last_name,division,fub_user_id`) || []
  if (!p) throw fail(404, 'Agent not found.')
  return p
}
async function oneRow(id) {
  const [o] = await sb(`one_on_ones?id=eq.${encodeURIComponent(id)}&select=*`) || []
  if (!o) throw fail(404, '1:1 not found.')
  return o
}
// The leaders of the groups an agent is in. If they're in none, the admins who can edit.
async function leadersOf(agentId) {
  const mem = await sb(`cohort_members?agent_id=eq.${agentId}&left_at=is.null&select=cohort_id`) || []
  const groups = mem.length ? await sb(`cohorts?id=in.(${mem.map(m => m.cohort_id).join(',')})&active=eq.true&select=leader_id`) || [] : []
  const ids = [...new Set(groups.map(g => g.leader_id).filter(Boolean))]
  if (ids.length) return ids
  const admins = await sb('profiles?account_type=eq.admin&view_only=eq.false&select=id') || []
  return admins.map(a => a.id)
}
const dayLabel = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const PREP_KEYS = ['winPersonal', 'winPro', 'grateful', 'challenge', 'overcome', 'support']
const cleanPrep = p => ({
  winPersonal: clip(p.winPersonal), winPro: clip(p.winPro), grateful: clip(p.grateful),
  challenge: clip(p.challenge, 1500), overcome: clip(p.overcome, 1500), support: clip(p.support, 1500),
})

const OO_MINUTES = 20
const isTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '')

// The calendar invite for one 1:1, to the agent and the leader. method: REQUEST or CANCEL.
async function ooInvite(o, method, { reason } = {}) {
  if (!o.meeting_time) return
  const [agent, leader] = await Promise.all([
    sb(`profiles?id=eq.${o.agent_id}&select=id,first_name,last_name,email`).then(r => (r || [])[0]),
    o.leader_id ? sb(`profiles?id=eq.${o.leader_id}&select=id,first_name,last_name,email,zoom_link`).then(r => (r || [])[0]) : null,
  ])
  if (!agent) return
  const time = String(o.meeting_time).slice(0, 5)
  const lf = leader ? leader.first_name || 'your leader' : 'your leader'
  const ics = buildIcs({
    method, uid: `oo-${o.id}@agentship.com`, seq: o.invite_seq || 0, date: o.meeting_date, time, minutes: OO_MINUTES,
    summary: `1:1: ${fullName(agent)} with ${leader ? fullName(leader) : 'Agentship'}`,
    description: method === 'CANCEL' ? (reason || 'This 1:1 was called off.') : `Prep is due the night before at 8:00 PM in Agentship > Coaching > 1:1. No prep means no meeting.\n${leader && leader.zoom_link ? 'Join: ' + leader.zoom_link : ''}`,
    location: leader && leader.zoom_link ? leader.zoom_link : 'Zoom',
    attendees: [agent, leader].filter(Boolean).map(p => ({ email: p.email, name: fullName(p) })),
  })
  const when = `${dLabel(o.meeting_date)} · ${timeLabel(time)} · ${OO_MINUTES} min`
  const where = whereLabel(leader && leader.zoom_link)
  if (method === 'CANCEL') {
    const t = `Your 1:1 on ${dLabel(o.meeting_date)} is off`
    await sendInvite(agent, { method, ics, subject: t, title: t, intro: reason || `${lf[0].toUpperCase() + lf.slice(1)} called off this 1:1. It’s been taken off your calendar.`, rows: [['Was', when]], ctaLabel: 'Open Coaching' })
    if (leader) await sendInvite(leader, { method, ics, subject: `1:1 with ${fullName(agent)} is off`, title: `1:1 with ${fullName(agent)} is off`, intro: reason || 'This 1:1 was called off and taken off your calendar.', rows: [['Was', when]], ctaLabel: 'Open the Leader Portal' })
    return
  }
  const due = `${dLabel(addDays(o.meeting_date, -1))} · 8:00 PM`
  const moved = (o.invite_seq || 0) > 0
  const t = moved ? `Your 1:1 moved to ${dLabel(o.meeting_date)}` : `Your 1:1 is ${dLabel(o.meeting_date)}`
  await sendInvite(agent, {
    method, ics, subject: t, title: t,
    intro: `${lf[0].toUpperCase() + lf.slice(1)} ${moved ? 'moved' : 'scheduled'} your 1:1 for ${longDate(o.meeting_date)} at ${timeLabel(time)}. Your prep is due ${due.replace(' · ', ' at ')}. Open Coaching, then 1:1, to finish it. No prep means no meeting, and it counts as a missed commitment.`,
    rows: [['When', when], ['Where', where], ['Prep due', due]], ctaLabel: 'Open my 1:1 prep',
  })
  if (leader) await sendInvite(leader, {
    method, ics, subject: `1:1 with ${fullName(agent)}: ${dLabel(o.meeting_date)}`, title: `1:1 with ${fullName(agent)}`,
    intro: `It’s on your calendar once you tap Yes. ${agent.first_name || 'They'}’ll get a reminder to submit prep by 8:00 PM the night before.`,
    rows: [['When', when], ['Where', where]], ctaLabel: 'Open the Leader Portal',
  })
}

// Tell the agent in the platform (bell + phone) that their 1:1 is on the calendar or moved.
// The email with the calendar invite comes from ooInvite.
async function tellScheduled(agentId, leader, date, time, moved, now) {
  const dueTonight = addDays(date, -1) === now.slice(0, 10)
  const when = `${dayLabel(date)}${time ? ' at ' + timeLabel(time) : ''}`
  const due = `${dayLabel(addDays(date, -1))} at 8:00 PM`
  const who = leader.first_name || 'Your leader'
  await notify([agentId], {
    actor: leader,
    bell: { type: moved ? 'oo_moved' : 'oo_scheduled', preview: `${when} · prep due ${dueTonight ? 'tonight at 8:00 PM' : due}` },
    push: { title: moved ? '1:1 moved' : '1:1 scheduled', body: `${who} ${moved ? 'moved' : 'set'} your 1:1 for ${when}. Prep due ${dueTonight ? 'tonight at 8:00 PM' : due}.` },
  })
}

async function patch(id, fields) {
  await sb(`one_on_ones?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() }) })
}

// The full commitment record for one agent: WIG commitments, 1:1 prep and 1:1 actions.
async function record(agent, today, now, sinceDate) {
  const since = sinceDate || addDays(today, -7 * (RISK_WEEKS + 10))
  const [wigRows, ooRows, mem] = await Promise.all([
    sb(`wig_commitments?agent_id=eq.${agent.id}&meeting_date=gte.${since}&select=*`),
    sb(`one_on_ones?agent_id=eq.${agent.id}&meeting_date=gte.${since}&select=*`),
    sb(`cohort_members?agent_id=eq.${agent.id}&select=cohort_id`),
  ])
  let wigItems = []
  if ((wigRows || []).length && (mem || []).length) {
    const cohorts = await sb(`cohorts?id=in.(${mem.map(m => m.cohort_id).join(',')})&select=*`) || []
    const cancelled = await sb(`wig_meetings?cohort_id=in.(${cohorts.map(c => c.id).join(',')})&cancelled=eq.true&select=cohort_id,meeting_date`) || []
    for (const c of cohorts) {
      const set = new Set(cancelled.filter(x => x.cohort_id === c.id).map(x => x.meeting_date))
      wigItems = wigItems.concat(commitmentStates(wigRows.filter(r => r.cohort_id === c.id), c, set, today).map(r => ({ kind: 'WIG', id: r.id, meeting_date: r.meeting_date, due: r.due, state: r.state, text: r.commitment, reason: r.cause_reason || '' })))
    }
  }
  const items = [...wigItems, ...oneOnOneItems(ooRows || [], now)]
  return {
    status: statusOf(items, today),
    items: items.filter(i => i.state !== 'open').sort((a, b) => b.due.localeCompare(a.due)).slice(0, sinceDate ? 400 : 20),
    rows: { oo: ooRows || [] },
  }
}

const view = (o, now) => ({
  id: o.id, date: o.meeting_date, time: o.meeting_time ? String(o.meeting_time).slice(0, 5) : null, state: stateOf(o, now), stateLabel: STATE_LABEL[stateOf(o, now)], prepDue: prepDue(o.meeting_date),
  prep: o.prep || {}, picks: o.picks || [], snapshot: o.snapshot || null, submittedAt: o.submitted_at,
  action: o.action || '', actionResult: o.action_result || null, heldAt: o.held_at, cancelReason: o.cancel_reason || '',
})

export async function handleOneOnOne(action, req, profile, today) {
  const now = easternNow()
  const q = req.query || {}
  const b = req.body || {}

  // ---------- The agent's 1:1 tab ----------
  if (action === 'oo') {
    const agentId = (q.agent || '').toString() || profile.id
    if (!(await canSee(profile, agentId))) throw fail(403, 'You can’t view that agent.')
    const agent = await agentRow(agentId)
    const self = agentId === profile.id
    const rows = await sb(`one_on_ones?agent_id=eq.${agentId}&select=*&order=meeting_date.desc&limit=40`) || []
    const upcoming = rows.filter(o => o.meeting_date >= today && ['ready', 'not_yet'].includes(stateOf(o, now))).pop() || null
    const leaderIds = [...new Set(rows.map(o => o.leader_id).filter(Boolean))]
    const leaders = leaderIds.length ? await sb(`profiles?id=in.(${leaderIds.join(',')})&select=id,first_name,last_name`) || [] : []
    const leaderName = id => { const l = leaders.find(x => x.id === id); return l ? fullName(l) : '' }
    const lastHeld = rows.find(o => o.status === 'held' && o.action)
    // Early prep and Ask for a 1:1 (Dec 16, 2026): only when nothing is on the calendar.
    const [draftRows, reqRows, groupLeaders] = upcoming ? [[], [], []] : await Promise.all([
      sb(`oo_drafts?agent_id=eq.${agentId}&select=prep,picks,updated_at`),
      sb(`oo_requests?agent_id=eq.${agentId}&resolved_at=is.null&select=requested_at&order=requested_at.desc&limit=1`),
      leadersOf(agentId).then(ids => ids.length ? sb(`profiles?id=in.(${ids.join(',')})&select=first_name,last_name`) : []),
    ])
    const [facts, rec, wins] = await Promise.all([
      // Filled in for the agent, and for a leader or admin looking at their tab (Dec 18, 2026).
      !upcoming || !upcoming.submitted_at ? prepFacts(agent, today) : null,
      record(agent, today, now),
      winsFor(agentId, Number(today.slice(0, 4))),
    ])
    const draftRow = (draftRows || [])[0]
    return {
      self, name: agent.first_name || '', today, now,
      next: upcoming ? { ...view(upcoming, now), leader: leaderName(upcoming.leader_id) } : null,
      draft: upcoming ? null : { id: 'draft', date: null, prep: draftRow?.prep || {}, picks: draftRow?.picks || [], updatedAt: draftRow?.updated_at || null, leader: (groupLeaders || []).map(fullName)[0] || '' },
      request: upcoming || !(reqRows || []).length ? null : { requestedAt: reqRows[0].requested_at },
      facts,
      canWrite: self && (upcoming ? stateOf(upcoming, now) === 'not_yet' : true),
      currentAction: lastHeld && !lastHeld.action_result ? { text: lastHeld.action, madeAt: lastHeld.meeting_date } : null,
      record: rec,
      // Past 1:1s. Leader notes only show when the leader shared them.
      past: rows.filter(o => o !== upcoming && (o.meeting_date < today || ['held', 'cancelled', 'not_prepared'].includes(stateOf(o, now)))).map(o => ({
        ...view(o, now), leader: leaderName(o.leader_id), sharedNotes: o.notes_shared ? (o.leader_notes || '') : '',
      })),
      wins,
    }
  }

  // ---------- The leader's panel for one agent ----------
  if (action === 'oo_leader') {
    const agentId = (q.agent || '').toString()
    if (!agentId || !['leader', 'admin'].includes(profile.account_type) || !(await canSee(profile, agentId))) throw fail(403, 'You can’t view that agent.')
    const agent = await agentRow(agentId)
    const rows = await sb(`one_on_ones?agent_id=eq.${agentId}&select=*&order=meeting_date.desc&limit=40`) || []
    // Open the one asked for, else the next one coming up, else the most recent.
    const upcoming = rows.filter(o => o.meeting_date >= today && ['ready', 'not_yet'].includes(stateOf(o, now))).pop()
    const sel = rows.find(o => o.id === q.id) || upcoming || rows[0] || null
    const prevHeld = sel ? rows.find(o => o.meeting_date < sel.meeting_date && o.status === 'held' && o.action) : rows.find(o => o.status === 'held' && o.action)
    const std = await standardFor(agent.division, today)
    const [rec, diag, picks, plan] = await Promise.all([
      record(agent, today, now),
      diagnosis(agent, today, std.rates),
      sel ? picksNow(agent, sel.picks, sel.submitted_at || sel.meeting_date) : [],
      planFor(agent.id, Number(today.slice(0, 4))),
    ])
    // Capacity check: a plan at or above the standard's capacity number goes to the 1:1.
    const capAt = Number(std.capacity_flag_closings) || 36
    const capacity = plan && Number(plan.tx) >= capAt ? { tx: Number(plan.tx), at: capAt } : null
    return {
      agent: { id: agent.id, name: fullName(agent), first: agent.first_name || '' },
      today, now,
      canEdit: await canLead(profile, agentId),
      current: sel ? { ...view(sel, now), picks, leaderNotes: sel.leader_notes || '', notesShared: !!sel.notes_shared } : null,
      lastAction: prevHeld ? { id: prevHeld.id, date: prevHeld.meeting_date, text: prevHeld.action, result: prevHeld.action_result || null } : null,
      diagnosis: diag,
      capacity,
      phase: await phaseInfo(agentId, today),
      status: rec.status,
      history: rows.map(o => ({ id: o.id, date: o.meeting_date, state: stateOf(o, now), stateLabel: STATE_LABEL[stateOf(o, now)], actionResult: o.action_result || null, hasAction: !!o.action })),
    }
  }

  // ---------- Agent Year (leaders only) ----------
  if (action === 'oo_year') {
    const agentId = (q.agent || '').toString()
    if (!agentId || !['leader', 'admin'].includes(profile.account_type) || !(await canSee(profile, agentId))) throw fail(403, 'You can’t view that agent.')
    const agent = await agentRow(agentId)
    const year = /^\d{4}$/.test(q.year || '') ? Number(q.year) : Number(today.slice(0, 4))
    const y0 = `${year}-01-01`, y1 = `${year}-12-31`
    const asOf = today < y1 ? today : y1
    const std = await standardFor(agent.division, asOf)
    const [rec, plan, deals, nurt, wigWins] = await Promise.all([
      record(agent, asOf, now, y0),
      planOf(agent.id, year),
      agent.fub_user_id ? sb(`leaderboard_deals?owner_fub_user_id=eq.${agent.fub_user_id}&closed_date=gte.${y0}&closed_date=lte.${y1}&select=agent_gci`) : [],
      sb(`nurtures?agent_id=eq.${agent.id}&week_bucket_start=gte.${addDays(y0, -6)}&week_bucket_start=lte.${y1}&select=week_bucket_start`),
      sb(`wig_commitments?agent_id=eq.${agent.id}&meeting_date=gte.${y0}&meeting_date=lte.${y1}&or=(win.not.is.null,lesson.not.is.null)&select=meeting_date,win,lesson&order=meeting_date.desc`),
    ])
    const items = rec.items.filter(i => i.meeting_date >= y0 && i.meeting_date <= y1)
    const decided = items.filter(i => ['done', 'missed', 'unmarked', 'cause'].includes(i.state))
    const ooYear = rec.rows.oo.filter(o => o.meeting_date >= y0 && o.meeting_date <= y1 && o.meeting_date <= today)
    // Weeks won: finished Win the Day weeks (Saturday to Friday) at or above the nurture standard.
    const perWeek = {}
    ;(nurt || []).forEach(n => { perWeek[n.week_bucket_start] = (perWeek[n.week_bucket_start] || 0) + 1 })
    const goal = Number(std.nurtures_per_week) || 15
    const weeksWon = Object.entries(perWeek).filter(([w, c]) => addDays(w, 6) < today && w.slice(0, 4) === String(year) && c >= goal).length
    // Wins book: everything from 1:1 prep, by date, plus WIG wins and lessons.
    const book = []
    ooYear.filter(o => o.submitted_at).forEach(o => book.push({ date: o.meeting_date, kind: '1:1', personal: o.prep?.winPersonal || '', pro: o.prep?.winPro || '', grateful: o.prep?.grateful || '' }))
    ;(wigWins || []).forEach(w => book.push({ date: w.meeting_date, kind: 'WIG', win: w.win || '', lesson: w.lesson || '' }))
    book.sort((a, b) => b.date.localeCompare(a.date))
    return {
      agent: { id: agent.id, name: fullName(agent), first: agent.first_name || '' }, year, today,
      canEdit: await canLead(profile, agentId),
      status: rec.status,
      excused: rec.items.filter(i => i.state === 'cause' && i.due >= addDays(today, -7 * RISK_WEEKS)).length,
      glance: {
        kept: decided.filter(i => i.state === 'done').length, of: decided.length,
        ooHeld: ooYear.filter(o => stateOf(o, now) === 'held').length,
        ooOf: ooYear.filter(o => ['held', 'not_prepared'].includes(stateOf(o, now))).length,
        weeksWon,
        planTx: plan ? Number(plan.tx) || 0 : null, actualTx: (deals || []).length,
        planGci: plan ? Math.round(Number(plan.gci) || 0) : null, actualGci: Math.round((deals || []).reduce((s, d) => s + (Number(d.agent_gci) || 0), 0)),
      },
      record: items,
      book,
      phase: await phaseInfo(agentId, today),
    }
  }

  // ---------- Alerts (leaders): everything that needs attention, worst first ----------
  if (action === 'oo_alerts') {
    if (!['leader', 'admin'].includes(profile.account_type)) throw fail(403, 'Not allowed.')
    const ids = [...(await visibleIds(profile))]
    if (!ids.length) return { alerts: [] }
    const people = await sb(`profiles?id=in.(${ids.join(',')})&select=id,first_name,last_name,division,fub_user_id`) || []
    const year = Number(today.slice(0, 4))
    const soon = addDays(today, 14)
    const out = []
    await Promise.all(people.map(async p => {
      const name = fullName(p)
      const add = (level, kind, text, open) => out.push({ agentId: p.id, agent: name, level, kind, text, open })
      if (!p.fub_user_id) add(2, 'fub', 'Not linked to Follow Up Boss, so there are no numbers for them anywhere.', null)
      const [rec, ph, plan, std, upcoming, asked] = await Promise.all([
        record(p, today, now), phaseInfo(p.id, today), planOf(p.id, year), standardFor(p.division, today),
        sb(`one_on_ones?agent_id=eq.${p.id}&meeting_date=gte.${today}&meeting_date=lte.${soon}&select=id,meeting_date,status,cancel_reason,submitted_at&order=meeting_date.asc`),
        sb(`oo_requests?agent_id=eq.${p.id}&resolved_at=is.null&select=requested_at&order=requested_at.desc&limit=1`),
      ])
      if ((asked || []).length) add(2, 'request', `Asked for a 1:1 on ${asked[0].requested_at.slice(0, 10)}. Pick a date and they’ll be told right away.`, 'oo')
      if (rec.status.level === 'risk') add(3, 'status', `At risk of a PIP: ${rec.status.misses} missed commitments in the last 6 weeks.`, 'year')
      else if (rec.status.level === 'watch') add(2, 'status', `Watch: ${rec.status.misses} missed commitments in the last 6 weeks.`, 'year')
      const recent = addDays(today, -14)
      rec.items.filter(i => i.kind === '1:1 prep' && i.state === 'missed' && i.due >= recent)
        .forEach(i => add(2, 'prep', `Missed 1:1 prep for ${i.due}, so the 1:1 was cancelled. Mark it for cause in Agent Year if it should be excused.`, 'year'))
      const unmarked = rec.items.filter(i => i.state === 'unmarked')
      if (unmarked.length) add(2, 'unmarked', `${unmarked.length} commitment${unmarked.length === 1 ? '' : 's'} came due with no answer, and count as missed until marked.`, 'year')
      if (ph.promptDue) add(2, 'phase', `${ph.outside} nurtures from outside the initial list. Time to decide on Phase 2.`, 'oo')
      const capAt = Number(std.capacity_flag_closings) || 36
      if (plan && Number(plan.tx) >= capAt) add(1, 'capacity', `Plan is ${plan.tx} closings. Talk about leverage at the next 1:1.`, 'oo')
      const next = (upcoming || []).find(o => ['ready', 'not_yet'].includes(stateOf(o, now)))
      if (!next && !(asked || []).length) add(1, 'schedule', 'No 1:1 scheduled in the next 2 weeks.', 'oo')
      else if (stateOf(next, now) === 'not_yet' && next.meeting_date <= addDays(today, 1)) add(1, 'prepdue', `1:1 on ${next.meeting_date} and prep isn’t in yet. Due 8:00 PM the night before.`, 'oo')
    }))
    out.sort((a, b) => b.level - a.level || a.agent.localeCompare(b.agent))
    return { alerts: out, today }
  }

  // ---------- My Agents: next 1:1 for everyone ----------
  if (action === 'oo_roster') {
    if (!['leader', 'admin'].includes(profile.account_type)) throw fail(403, 'Not allowed.')
    const ids = [...(await visibleIds(profile))]
    // Agents in a group this person leads. My Agents shows only these for a leader, and shows them
    // even if they're kept off the roster (test accounts), so a leader can test with a test agent.
    const ledGroups = (await sb(`cohorts?active=eq.true&leader_id=eq.${profile.id}&select=id`)) || []
    const ledRows = ledGroups.length ? (await sb(`cohort_members?cohort_id=in.(${ledGroups.map(g => g.id).join(',')})&left_at=is.null&select=agent_id`)) || [] : []
    const led = [...new Set(ledRows.map(m => m.agent_id))]
    // Admins see everyone; a leader sees only the group(s) they lead (Melissa, Dec 18, 2026).
    const allIds = [...new Set([...ids, ...led])]
    const visible = profile.account_type === 'admin' ? null : led
    if (!allIds.length) return { next: {}, led, visible, status: {} }
    const rows = await sb(`one_on_ones?agent_id=in.(${allIds.join(',')})&meeting_date=gte.${today}&select=id,agent_id,meeting_date,status,cancel_reason,submitted_at&order=meeting_date.asc`) || []
    const next = {}
    for (const o of rows) {
      const st = stateOf(o, now)
      if (next[o.agent_id] || !['ready', 'not_yet'].includes(st)) continue
      next[o.agent_id] = { id: o.id, date: o.meeting_date, state: st }
    }
    // Commitment status (rolling 6 weeks) for the Commitments column.
    const status = {}
    await Promise.all((visible || allIds).map(async id => {
      try { const r = await record({ id }, today, now); status[id] = { level: r.status.level, label: r.status.label, misses: r.status.misses } } catch { /* leave blank */ }
    }))
    return { next, led, visible, status, canEdit: !profile.view_only }
  }

  if (req.method !== 'POST') throw fail(400, 'Unknown request.')

  // ---------- Leader: phases ----------
  // oo_phase: { agentId, phase: 1 | 2, focus: 'set' | 'met' | 'clients' }   oo_phase_later: { agentId } ("Not yet")
  if (action === 'oo_phase' || action === 'oo_phase_later') {
    if (!b.agentId || !(await canLead(profile, b.agentId))) throw fail(403, 'Only the agent’s leader can do that.')
    const cur = await phaseInfo(b.agentId, today)
    // What's in effect today becomes the stored phase, so an earlier change that already started is kept.
    const base = { agent_id: b.agentId, phase: cur.phase, focus: cur.phase === 2 ? cur.focus : null, prompt_at: cur.promptAt, updated_at: new Date().toISOString() }
    let row, msg
    if (action === 'oo_phase_later') {
      const next = FIRST_PROMPT + PROMPT_EVERY * (Math.floor(Math.max(0, cur.outside - FIRST_PROMPT) / PROMPT_EVERY) + 1)
      row = { ...base, prompt_at: next, ...(cur.pending ? { pending_phase: cur.pending.phase, pending_focus: cur.pending.focus === 'nurture' ? null : cur.pending.focus, pending_from: cur.pending.from } : {}) }
      msg = 'You’ll be asked again at the next 50.'
    } else {
      const phase = Number(b.phase) === 2 ? 2 : 1
      const focus = phase === 2 ? b.focus : null
      if (phase === 2 && !['set', 'met', 'clients'].includes(focus)) throw fail(400, 'Pick the Phase 2 focus.')
      const same = phase === cur.phase && (phase === 1 || focus === cur.focus)
      if (cur.phase === 1 && phase === 2) {
        // Unlocking Phase 2 starts right away.
        row = { ...base, phase: 2, focus, unlocked_by: profile.id, unlocked_at: new Date().toISOString(), pending_phase: null, pending_focus: null, pending_from: null }
        msg = `Phase 2 unlocked. Focus: ${FOCUS[focus].label}, starting today.`
      } else if (same) {
        // Choosing what's already in effect cancels a waiting change.
        row = { ...base, pending_phase: null, pending_focus: null, pending_from: null }
        msg = cur.pending ? 'The waiting change is cancelled.' : 'No change.'
      } else {
        const from = firstOfNextMonth(today)
        row = { ...base, pending_phase: phase, pending_focus: focus, pending_from: from }
        msg = `${phase === 2 ? 'Focus changes to ' + FOCUS[focus].label : 'Back to Phase 1'} on ${from}.`
      }
    }
    await sb('agent_phases?on_conflict=agent_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(row) })
    return { saved: true, message: msg }
  }

  // ---------- Leader: a miss was (or wasn't) for cause ----------
  if (action === 'oo_cause') {
    const cause = !!b.cause
    const reason = cause ? clip(b.reason, 300) || null : null
    if (b.kind === 'WIG') {
      const [w] = await sb(`wig_commitments?id=eq.${encodeURIComponent(b.id)}&select=id,agent_id`) || []
      if (!w) throw fail(404, 'Commitment not found.')
      if (!(await canLead(profile, w.agent_id))) throw fail(403, 'Only the agent’s leader can do that.')
      await sb(`wig_commitments?id=eq.${w.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ result: cause ? 'cause' : 'missed', result_by: profile.id, result_at: new Date().toISOString(), cause_reason: reason, updated_at: new Date().toISOString() }) })
      return { saved: true }
    }
    const o = await oneRow(b.id)
    if (!(await canLead(profile, o.agent_id))) throw fail(403, 'Only the agent’s leader can do that.')
    if (b.kind === '1:1 action') await patch(o.id, { action_result: cause ? 'cause' : 'missed', action_result_by: profile.id, action_cause_reason: reason })
    else if (b.kind === '1:1 prep') await patch(o.id, { prep_cause: cause, prep_cause_reason: reason })
    else throw fail(400, 'Unknown commitment type.')
    return { saved: true }
  }

  // ---------- Agent: save or submit prep ----------
  if (action === 'oo_prep' && b.id === 'draft') {
    // Early prep: saves as they go, nothing to submit until a date is set.
    const facts = await prepFacts(await agentRow(profile.id), today)
    const allowed = { next: new Set(facts.nextOptions.map(d => String(d.dealId))), uc30: new Set(facts.ucOptions.map(d => String(d.dealId))) }
    const picks = (Array.isArray(b.picks) ? b.picks : []).filter(x => allowed[x.kind] && allowed[x.kind].has(String(x.dealId))).slice(0, 12).map(x => {
      const d = (x.kind === 'next' ? facts.nextOptions : facts.ucOptions).find(y => String(y.dealId) === String(x.dealId))
      return { kind: x.kind, dealId: d.dealId, name: d.name, side: d.side, source: d.source, rating: x.kind === 'next' && ['A', 'B'].includes(x.rating) ? x.rating : null }
    })
    await sb('oo_drafts?on_conflict=agent_id', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ agent_id: profile.id, prep: cleanPrep(b.prep || {}), picks, updated_at: new Date().toISOString() }),
    })
    return { saved: true, submitted: false }
  }

  if (action === 'oo_request') {
    const open = await sb(`oo_requests?agent_id=eq.${profile.id}&resolved_at=is.null&select=id`) || []
    if (open.length) return { saved: true, already: true }
    const up = await sb(`one_on_ones?agent_id=eq.${profile.id}&meeting_date=gte.${today}&status=eq.scheduled&select=id`) || []
    if (up.length) throw fail(409, 'You already have a 1:1 on the calendar.')
    await sb('oo_requests', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ agent_id: profile.id }) })
    const who = fullName(profile) || 'An agent'
    await notify(await leadersOf(profile.id), {
      actor: profile,
      bell: { type: 'oo_request', preview: 'Pick a date in Leader Portal > Alerts' },
      email: {
        subject: `${who} asked for a 1:1`,
        title: `${who} asked for a 1:1`,
        intro: `${profile.first_name || who} would like a 1:1 with you. Open the Leader Portal, go to Alerts, and click Schedule a 1:1 to pick the date. They'll be told as soon as it's set.`,
        ctaLabel: 'Schedule the 1:1',
      },
      push: { title: '1:1 requested', body: `${who} asked for a 1:1. Pick a date in Leader Portal > Alerts.` },
    })
    return { saved: true }
  }

  if (action === 'oo_prep') {
    const o = await oneRow(b.id)
    if (o.agent_id !== profile.id) throw fail(403, 'Only the agent can fill in their prep.')
    if (stateOf(o, now) !== 'not_yet') throw fail(409, o.submitted_at ? 'Your prep is already submitted.' : 'The prep deadline has passed.')
    const prep = cleanPrep(b.prep || {})
    // Picks must be the agent's own deals from the lists they were offered.
    const facts = await prepFacts(await agentRow(profile.id), today)
    const allowed = { next: new Set(facts.nextOptions.map(d => String(d.dealId))), uc30: new Set(facts.ucOptions.map(d => String(d.dealId))) }
    const src = Array.isArray(b.picks) ? b.picks : []
    const picks = src.filter(x => allowed[x.kind] && allowed[x.kind].has(String(x.dealId))).slice(0, 12).map(x => {
      const d = (x.kind === 'next' ? facts.nextOptions : facts.ucOptions).find(y => String(y.dealId) === String(x.dealId))
      return { kind: x.kind, dealId: d.dealId, name: d.name, side: d.side, source: d.source, rating: x.kind === 'next' && ['A', 'B'].includes(x.rating) ? x.rating : null }
    })
    const fields = { prep, picks }
    if (b.submit) {
      const missing = PREP_KEYS.filter(k => !prep[k])
      if (missing.length) throw fail(400, 'Answer every question before you submit.')
      if (picks.filter(x => x.kind === 'next').length < Math.min(4, facts.nextOptions.length)) throw fail(400, 'Pick your next 4 clients before you submit.')
      fields.submitted_at = new Date().toISOString()
      fields.snapshot = { financial: facts.financial, taken: facts.taken, uc: facts.uc, sourceMix: facts.sourceMix, asOf: today }
    }
    await patch(o.id, fields)
    // "One professional win" also fills a blank win on the WIG within 7 days before this 1:1 (Dec 18, 2026).
    if (prep.winPro) await winToWig(profile.id, o.meeting_date, prep.winPro)
    return { saved: true, submitted: !!b.submit }
  }

  // ---------- Leader actions ----------
  if (action === 'oo_schedule') {
    if (!isDate(b.date)) throw fail(400, 'Pick a date.')
    if (b.date < today) throw fail(400, 'Pick today or a later date.')
    if (b.id) {
      const o = await oneRow(b.id)
      if (!(await canLead(profile, o.agent_id))) throw fail(403, 'Only the agent’s leader can do that.')
      if (o.status === 'held') throw fail(409, 'That 1:1 was already held.')
      const time = isTime(b.time) ? b.time : (o.meeting_time ? String(o.meeting_time).slice(0, 5) : null)
      if (!time) throw fail(400, 'Pick a time.')
      const dueTonight = addDays(b.date, -1) === today && now.slice(11, 13) >= '12'
      const seq = (o.invite_seq || 0) + 1
      await patch(o.id, { meeting_date: b.date, meeting_time: time, status: 'scheduled', cancel_reason: null, cancel_sent_at: null, invite_seq: seq, reminded_at: dueTonight ? new Date().toISOString() : null })
      await tellScheduled(o.agent_id, profile, b.date, time, true, now)
      await ooInvite({ ...o, meeting_date: b.date, meeting_time: time, invite_seq: seq }, 'REQUEST')
      return { saved: true }
    }
    if (!b.agentId || !(await canLead(profile, b.agentId))) throw fail(403, 'Only the agent’s leader can do that.')
    const clash = await sb(`one_on_ones?agent_id=eq.${b.agentId}&meeting_date=eq.${b.date}&select=id`) || []
    if (clash.length) throw fail(409, 'There’s already a 1:1 on that date.')
    if (!isTime(b.time)) throw fail(400, 'Pick a time.')
    // Early prep the agent already started comes along with the new 1:1.
    const [draft] = await sb(`oo_drafts?agent_id=eq.${b.agentId}&select=prep,picks`) || []
    // A win the agent already gave for that week's WIG starts their "One professional win".
    const startPrep = { ...((draft && draft.prep) || {}) }
    if (!startPrep.winPro) { const w = await wigWinFor(b.agentId, b.date); if (w) startPrep.winPro = w }
    const dueTonight = addDays(b.date, -1) === today && now.slice(11, 13) >= '12'
    const [made] = await sb('one_on_ones', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        agent_id: b.agentId, leader_id: profile.id, meeting_date: b.date, meeting_time: b.time, created_by: profile.id,
        ...(draft ? { picks: draft.picks || [] } : {}),
        ...(Object.keys(startPrep).length ? { prep: startPrep } : {}),
        ...(dueTonight ? { reminded_at: new Date().toISOString() } : {}),
      }),
    }) || []
    if (draft) await sb(`oo_drafts?agent_id=eq.${b.agentId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
    await sb(`oo_requests?agent_id=eq.${b.agentId}&resolved_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ resolved_at: new Date().toISOString() }) })
    await tellScheduled(b.agentId, profile, b.date, b.time, false, now)
    if (made) await ooInvite(made, 'REQUEST')
    return { saved: true }
  }

  const o = await oneRow(b.id)
  if (!(await canLead(profile, o.agent_id))) throw fail(403, 'Only the agent’s leader can do that.')

  if (action === 'oo_cancel') {
    if (o.status === 'held') throw fail(409, 'That 1:1 was already held.')
    await patch(o.id, { status: 'cancelled', cancel_reason: clip(b.reason, 200) || 'Called off by leader', invite_seq: (o.invite_seq || 0) + 1 })
    await ooInvite({ ...o, invite_seq: (o.invite_seq || 0) + 1 }, 'CANCEL', { reason: b.reason ? `This 1:1 was called off: ${clip(b.reason, 200)}` : null })
    return { saved: true }
  }
  if (action === 'oo_update') {
    const fields = {}
    // The 1:1 action comes as actionText: "action" is the request name (fixed Dec 18, 2026; it used to
    // never save, and saving notes wrote "oo_update" into the action).
    if ('actionText' in b) fields.action = clip(b.actionText, 500) || null
    if ('leaderNotes' in b) fields.leader_notes = clip(b.leaderNotes, 4000) || null
    if ('notesShared' in b) fields.notes_shared = !!b.notesShared
    await patch(o.id, fields)
    return { saved: true }
  }
  if (action === 'oo_mark_action') {
    const result = b.result == null ? null : String(b.result)
    if (result !== null && !['done', 'missed', 'cause'].includes(result)) throw fail(400, 'Unknown result.')
    if (!o.action) throw fail(409, 'There’s no action on that 1:1.')
    await patch(o.id, { action_result: result, action_result_by: result ? profile.id : null })
    return { saved: true }
  }
  if (action === 'oo_held') {
    if (!o.submitted_at) throw fail(409, 'Prep wasn’t submitted, so this 1:1 doesn’t happen.')
    await patch(o.id, { status: 'held', held_at: new Date().toISOString() })
    return { saved: true }
  }
  throw fail(400, 'Unknown request.')
}

// Hourly. At noon Eastern, remind anyone whose prep is due tonight and isn't in yet.
// 8:00 PM Eastern or later: a 1:1 tomorrow with no prep is off, so take it off both calendars.
export async function cancelUnprepped() {
  const now = easternNow()
  if (now.slice(11, 13) < '20') return { skipped: 'Before 8:00 PM Eastern.' }
  const tomorrow = addDays(now.slice(0, 10), 1)
  const rows = await sb(`one_on_ones?meeting_date=eq.${tomorrow}&status=eq.scheduled&submitted_at=is.null&cancel_sent_at=is.null&meeting_time=not.is.null&select=*`) || []
  for (const o of rows) {
    const seq = (o.invite_seq || 0) + 1
    await patch(o.id, { cancel_sent_at: new Date().toISOString(), invite_seq: seq })
    await ooInvite({ ...o, invite_seq: seq }, 'CANCEL', { reason: 'Prep wasn’t submitted by 8:00 PM, so tomorrow’s 1:1 is off and it’s been taken off your calendar. It counts as a missed commitment.' })
  }
  return { cancelled: rows.length }
}

export async function remindPrep() {
  const now = easternNow()
  if (now.slice(11, 13) !== '12') return { skipped: 'Not noon Eastern.' }
  const tomorrow = addDays(now.slice(0, 10), 1)
  const rows = await sb(`one_on_ones?meeting_date=eq.${tomorrow}&status=eq.scheduled&submitted_at=is.null&reminded_at=is.null&select=id,agent_id`) || []
  if (!rows.length) return { sent: 0 }
  let sent = 0
  for (const r of rows) {
    // Bell, email and phone (Dec 16, 2026). notify() skips anyone with Win the Day notifications off.
    const out = await notify([r.agent_id], {
      actor: null,
      bell: { type: 'oo_prep_due', preview: `1:1 ${dayLabel(tomorrow)} · prep due tonight at 8:00 PM` },
      email: {
        subject: 'Your 1:1 prep is due tonight',
        title: 'Your 1:1 prep is due tonight',
        intro: `Your 1:1 is ${dayLabel(tomorrow)}. Submit your prep by 8:00 PM tonight, or the 1:1 is cancelled and counts as a missed commitment. Open Coaching, then 1:1.`,
        ctaLabel: 'Finish my prep',
      },
      push: { title: '1:1 prep due tonight', body: 'Submit your prep by 8:00 PM or tomorrow’s 1:1 is cancelled.' },
    })
    sent += out.told
    await patch(r.id, { reminded_at: new Date().toISOString() })
  }
  return { sent }
}
