// api/_wtd/admin-api.js
// Standards & Groups (Headquarters, admins only), handled for /api/wig (actions starting with "admin").
//
//   GET  ?action=admin                                   groups, members, leaders, agents, standards history
//   POST { action: 'admin_group', id?, name, division, leaderId, startDate, cadenceWeeks, active }
//   POST { action: 'admin_member', cohortId, agentId, add }   add someone, or take them out (kept in history)
//   POST { action: 'admin_standard', division, effectiveDate, nurturesPerWeek, apptsSetPerWeek,
//          apptsHeldPerWeek, takenPerMonth, takenFloorPhase2, capacityClosings, rates }
//
// Groups and members are never deleted: a group is turned off, a member gets a "left" date,
// and a standard change is a new row with its own start date, so history stays true.

import { sb, dow } from './core.js'

function fail(status, message) { const e = new Error(message); e.status = status; return e }
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '')
const int = (v, lo, hi) => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < lo || n > hi) throw fail(400, `Enter a number from ${lo} to ${hi}.`); return n }
const fullName = p => `${p.first_name || ''} ${p.last_name || ''}`.trim()
const STEPS = ['nurture', 'set', 'met', 'clients', 'uc']

export async function handleAdmin(action, req, profile, today) {
  if (profile.account_type !== 'admin') throw fail(403, 'Standards & Groups is for admins.')
  const b = req.body || {}

  if (action === 'admin') {
    const [groups, members, people, standards] = await Promise.all([
      sb('cohorts?select=*&order=active.desc,name.asc'),
      sb('cohort_members?select=id,cohort_id,agent_id,joined_at,left_at&order=joined_at.asc'),
      sb('profiles?select=id,first_name,last_name,account_type,division,fub_user_id&order=first_name.asc'),
      sb('standards?scope=eq.division&select=*&order=division.asc,effective_date.desc'),
    ])
    const name = id => { const p = (people || []).find(x => x.id === id); return p ? fullName(p) : 'Unknown' }
    return {
      today, canEdit: !profile.view_only,
      groups: (groups || []).map(g => ({
        id: g.id, name: g.name, division: g.division, leaderId: g.leader_id, leader: g.leader_id ? name(g.leader_id) : '',
        startDate: g.start_date, cadenceWeeks: g.cadence_weeks || 1, active: g.active,
        members: (members || []).filter(m => m.cohort_id === g.id).map(m => ({ id: m.id, agentId: m.agent_id, name: name(m.agent_id), joined: m.joined_at, left: m.left_at })),
      })),
      leaders: (people || []).filter(p => ['leader', 'admin'].includes(p.account_type)).map(p => ({ id: p.id, name: fullName(p), type: p.account_type })),
      agents: (people || []).filter(p => p.division || p.fub_user_id).filter(p => p.account_type === 'agent').map(p => ({ id: p.id, name: fullName(p), division: p.division })),
      standards: (standards || []).map(s => ({
        id: s.id, division: s.division, effectiveDate: s.effective_date,
        nurturesPerWeek: s.nurtures_per_week, apptsSetPerWeek: s.appts_set_per_week, apptsHeldPerWeek: s.appts_held_per_week,
        takenPerMonth: s.taken_per_month_phase1, takenFloorPhase2: s.taken_floor_phase2, capacityClosings: s.capacity_flag_closings, rates: s.rates || {},
      })),
    }
  }

  if (profile.view_only) throw fail(403, 'Your account can look but not change things.')

  if (action === 'admin_group') {
    const name = String(b.name || '').trim().slice(0, 80)
    if (!name) throw fail(400, 'Give the group a name.')
    if (!['program', 'collective'].includes(b.division)) throw fail(400, 'Pick Program or Collective.')
    if (!isDate(b.startDate)) throw fail(400, 'Pick the date of the first meeting.')
    const cadence = int(b.cadenceWeeks, 1, 4)
    if (b.leaderId) {
      const [l] = await sb(`profiles?id=eq.${encodeURIComponent(b.leaderId)}&select=account_type`) || []
      if (!l || !['leader', 'admin'].includes(l.account_type)) throw fail(400, 'The leader needs a leader account first.')
    }
    const row = { name, division: b.division, leader_id: b.leaderId || null, start_date: b.startDate, wig_day: dow(b.startDate), cadence_weeks: cadence, active: b.active !== false }
    if (b.id) await sb(`cohorts?id=eq.${encodeURIComponent(b.id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) })
    else await sb('cohorts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) })
    return { saved: true }
  }

  if (action === 'admin_member') {
    if (!b.cohortId || !b.agentId) throw fail(400, 'Pick a group and an agent.')
    const open = await sb(`cohort_members?cohort_id=eq.${encodeURIComponent(b.cohortId)}&agent_id=eq.${encodeURIComponent(b.agentId)}&left_at=is.null&select=id`) || []
    if (b.add) {
      if (open.length) throw fail(409, 'They’re already in this group.')
      await sb('cohort_members', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ cohort_id: b.cohortId, agent_id: b.agentId, joined_at: today }) })
    } else {
      if (!open.length) throw fail(409, 'They’re not in this group.')
      await sb(`cohort_members?id=eq.${open[0].id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ left_at: today }) })
    }
    return { saved: true }
  }

  if (action === 'admin_standard') {
    if (!['program', 'collective'].includes(b.division)) throw fail(400, 'Pick Program or Collective.')
    if (!isDate(b.effectiveDate)) throw fail(400, 'Pick the date this standard starts.')
    const rates = {}
    for (const k of STEPS) rates[k] = int((b.rates || {})[k], 1, k === 'uc' ? 90 : 100)
    const row = {
      scope: 'division', division: b.division, effective_date: b.effectiveDate, created_by: profile.id,
      nurtures_per_week: int(b.nurturesPerWeek, 0, 200), appts_set_per_week: int(b.apptsSetPerWeek, 0, 50), appts_held_per_week: int(b.apptsHeldPerWeek, 0, 50),
      taken_per_month_phase1: int(b.takenPerMonth, 0, 30), taken_floor_phase2: int(b.takenFloorPhase2, 0, 30), capacity_flag_closings: int(b.capacityClosings, 1, 200), rates,
    }
    await sb('standards', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) })
    return { saved: true }
  }

  throw fail(400, 'Unknown request.')
}
