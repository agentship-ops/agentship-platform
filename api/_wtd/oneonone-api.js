// api/_wtd/oneonone-api.js
// The 1:1 requests, handled for /api/wig (every action starts with "oo").
//
//   GET  ?action=oo[&agent=<id>]                 the agent's 1:1 tab (leaders/admins can open any agent's, look-only)
//   GET  ?action=oo_leader&agent=<id>[&id=<1:1>]  the leader's 1:1 panel for one agent
//   GET  ?action=oo_roster                        next 1:1 and prep status for everyone the viewer can see (My Agents)
//   POST { action: 'oo_prep', id, prep, picks, submit }        agent saves or submits their prep (before the deadline)
//   POST { action: 'oo_schedule', agentId, date, id? }         leader sets (or moves) a 1:1 date
//   POST { action: 'oo_cancel', id, reason }                   leader calls off a 1:1 (not counted as a miss)
//   POST { action: 'oo_update', id, action?, leaderNotes?, notesShared? }
//   POST { action: 'oo_mark_action', id, result }              leader marks the last action: done | missed | cause | null
//   POST { action: 'oo_held', id }                             leader marks the 1:1 held
// Scheduled (x-push-secret): POST ?action=oo_remind            hourly; at noon Eastern, remind anyone whose prep is due tonight

import webpush from 'web-push'
import { sb, addDays } from './core.js'
import { standardFor, planFor } from './board.js'
import { cohortsFor, commitmentStates, statusOf, RISK_WEEKS } from './wig.js'
import { easternNow, prepDue, stateOf, STATE_LABEL, oneOnOneItems, prepFacts, picksNow, diagnosis, winsFor } from './oneonone.js'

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
async function patch(id, fields) {
  await sb(`one_on_ones?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() }) })
}

// The full commitment record for one agent: WIG commitments, 1:1 prep and 1:1 actions.
async function record(agent, today, now) {
  const since = addDays(today, -7 * (RISK_WEEKS + 10))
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
      wigItems = wigItems.concat(commitmentStates(wigRows.filter(r => r.cohort_id === c.id), c, set, today).map(r => ({ kind: 'WIG', meeting_date: r.meeting_date, due: r.due, state: r.state, text: r.commitment })))
    }
  }
  const items = [...wigItems, ...oneOnOneItems(ooRows || [], now)]
  return {
    status: statusOf(items, today),
    items: items.filter(i => i.state !== 'open').sort((a, b) => b.due.localeCompare(a.due)).slice(0, 20),
  }
}

const view = (o, now) => ({
  id: o.id, date: o.meeting_date, state: stateOf(o, now), stateLabel: STATE_LABEL[stateOf(o, now)], prepDue: prepDue(o.meeting_date),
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
    const [facts, rec, wins] = await Promise.all([
      upcoming && !upcoming.submitted_at ? prepFacts(agent, today) : null,
      record(agent, today, now),
      winsFor(agentId, Number(today.slice(0, 4))),
    ])
    return {
      self, name: agent.first_name || '', today, now,
      next: upcoming ? { ...view(upcoming, now), leader: leaderName(upcoming.leader_id) } : null,
      facts,
      canWrite: self && !!upcoming && stateOf(upcoming, now) === 'not_yet',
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
      status: rec.status,
      history: rows.map(o => ({ id: o.id, date: o.meeting_date, state: stateOf(o, now), stateLabel: STATE_LABEL[stateOf(o, now)], actionResult: o.action_result || null, hasAction: !!o.action })),
    }
  }

  // ---------- My Agents: next 1:1 for everyone ----------
  if (action === 'oo_roster') {
    if (!['leader', 'admin'].includes(profile.account_type)) throw fail(403, 'Not allowed.')
    const ids = [...(await visibleIds(profile))]
    if (!ids.length) return { next: {} }
    const rows = await sb(`one_on_ones?agent_id=in.(${ids.join(',')})&meeting_date=gte.${today}&select=id,agent_id,meeting_date,status,cancel_reason,submitted_at&order=meeting_date.asc`) || []
    const next = {}
    for (const o of rows) {
      const st = stateOf(o, now)
      if (next[o.agent_id] || !['ready', 'not_yet'].includes(st)) continue
      next[o.agent_id] = { id: o.id, date: o.meeting_date, state: st }
    }
    return { next, canEdit: !profile.view_only }
  }

  if (req.method !== 'POST') throw fail(400, 'Unknown request.')

  // ---------- Agent: save or submit prep ----------
  if (action === 'oo_prep') {
    const o = await oneRow(b.id)
    if (o.agent_id !== profile.id) throw fail(403, 'Only the agent can fill in their prep.')
    if (stateOf(o, now) !== 'not_yet') throw fail(409, o.submitted_at ? 'Your prep is already submitted.' : 'The prep deadline has passed.')
    const p = b.prep || {}
    const prep = {
      winPersonal: clip(p.winPersonal), winPro: clip(p.winPro), grateful: clip(p.grateful),
      challenge: clip(p.challenge, 1500), overcome: clip(p.overcome, 1500), support: clip(p.support, 1500),
    }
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
      const missing = ['winPersonal', 'winPro', 'grateful', 'challenge', 'overcome', 'support'].filter(k => !prep[k])
      if (missing.length) throw fail(400, 'Answer every question before you submit.')
      if (picks.filter(x => x.kind === 'next').length < Math.min(4, facts.nextOptions.length)) throw fail(400, 'Pick your next 4 clients before you submit.')
      fields.submitted_at = new Date().toISOString()
      fields.snapshot = { financial: facts.financial, taken: facts.taken, uc: facts.uc, sourceMix: facts.sourceMix, asOf: today }
    }
    await patch(o.id, fields)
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
      await patch(o.id, { meeting_date: b.date, status: 'scheduled', cancel_reason: null, reminded_at: null })
      return { saved: true }
    }
    if (!b.agentId || !(await canLead(profile, b.agentId))) throw fail(403, 'Only the agent’s leader can do that.')
    const clash = await sb(`one_on_ones?agent_id=eq.${b.agentId}&meeting_date=eq.${b.date}&select=id`) || []
    if (clash.length) throw fail(409, 'There’s already a 1:1 on that date.')
    await sb('one_on_ones', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ agent_id: b.agentId, leader_id: profile.id, meeting_date: b.date, created_by: profile.id }),
    })
    return { saved: true }
  }

  const o = await oneRow(b.id)
  if (!(await canLead(profile, o.agent_id))) throw fail(403, 'Only the agent’s leader can do that.')

  if (action === 'oo_cancel') {
    if (o.status === 'held') throw fail(409, 'That 1:1 was already held.')
    await patch(o.id, { status: 'cancelled', cancel_reason: clip(b.reason, 200) || 'Called off by leader' })
    return { saved: true }
  }
  if (action === 'oo_update') {
    const fields = {}
    if ('action' in b) fields.action = clip(b.action, 500) || null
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
export async function remindPrep() {
  const now = easternNow()
  if (now.slice(11, 13) !== '12') return { skipped: 'Not noon Eastern.' }
  const tomorrow = addDays(now.slice(0, 10), 1)
  const rows = await sb(`one_on_ones?meeting_date=eq.${tomorrow}&status=eq.scheduled&submitted_at=is.null&reminded_at=is.null&select=id,agent_id`) || []
  if (!rows.length) return { sent: 0 }
  const prefs = await sb('notification_prefs?select=user_id,win_the_day') || []
  const off = new Set(prefs.filter(p => p.win_the_day === false).map(p => p.user_id))
  webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VITE_VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)
  let sent = 0
  for (const r of rows) {
    if (!off.has(r.agent_id)) {
      const subs = await sb(`push_subscriptions?user_id=eq.${r.agent_id}&select=endpoint,p256dh,auth`) || []
      const body = JSON.stringify({ title: '1:1 prep due tonight', body: 'Submit your prep by 8:00 PM or tomorrow’s 1:1 is cancelled.', url: '/dashboard' })
      for (const s of subs) {
        try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body); sent++ } catch (e) { /* stale subscription */ }
      }
    }
    await patch(r.id, { reminded_at: new Date().toISOString() })
  }
  return { sent }
}
