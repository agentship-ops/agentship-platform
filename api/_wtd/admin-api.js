// api/_wtd/admin-api.js
// Standards & Groups (Headquarters, admins only), handled for /api/wig (actions starting with "admin").
//
//   GET  ?action=admin                                   groups, members, leaders, agents, standards history
//   POST { action: 'admin_group', id?, name, division, leaderId, startDate, cadenceWeeks, active,
//          wigTime, wigMinutes, leaderZoom }   time is Eastern; the Zoom link is saved on the leader
//          (used for their WIG and their 1:1s). Saving a change to when or where sends everyone in
//          the group an updated calendar invite; turning a group off takes it off their calendars.
//   POST { action: 'admin_member', cohortId, agentId, add }   add someone, or take them out (kept in history)
//   POST { action: 'admin_standard', division, effectiveDate, nurturesPerWeek, apptsSetPerWeek,
//          apptsHeldPerWeek, takenPerMonth, takenFloorPhase2, capacityClosings, rates }
//
// Groups and members are never deleted: a group is turned off, a member gets a "left" date,
// and a standard change is a new row with its own start date, so history stays true.

import { sb, dow } from './core.js'
import { buildIcs, sendInvite, timeLabel, longDate, whereLabel } from './calendar.js'

function fail(status, message) { const e = new Error(message); e.status = status; return e }
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '')
const int = (v, lo, hi) => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < lo || n > hi) throw fail(400, `Enter a number from ${lo} to ${hi}.`); return n }
const fullName = p => `${p.first_name || ''} ${p.last_name || ''}`.trim()
const STEPS = ['nurture', 'set', 'met', 'clients', 'uc']
const isTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '')
const DAYNAME = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' })

// The repeating WIG invite for one person in a group. method: REQUEST or CANCEL.
async function wigInvite(g, personId, method, leaderView = false) {
  if (!g.wig_time || !personId) return
  const [p] = await sb(`profiles?id=eq.${personId}&select=id,first_name,last_name,email`) || []
  const [leader] = g.leader_id ? await sb(`profiles?id=eq.${g.leader_id}&select=first_name,last_name,zoom_link`) || [] : []
  if (!p) return
  const time = String(g.wig_time).slice(0, 5), mins = g.wig_minutes || 30
  const often = (g.cadence_weeks || 1) === 1 ? `Every ${DAYNAME(g.start_date)}` : `Every other ${DAYNAME(g.start_date)}`
  const link = leader && leader.zoom_link
  const ics = buildIcs({
    method, uid: `wig-${g.id}-${p.id}@agentship.com`, seq: g.invite_seq || 0, date: g.start_date, time, minutes: mins, repeatWeeks: g.cadence_weeks || 1,
    summary: g.name, location: link || 'Zoom',
    description: method === 'CANCEL' ? 'This WIG is off your calendar.' : `Come with your numbers, last week’s commitment, and this week’s.${leader ? ' Led by ' + fullName(leader) + '.' : ''}${link ? '\nJoin: ' + link : ''}`,
    attendees: [{ email: p.email, name: fullName(p) }],
  })
  const when = `${often} · ${timeLabel(time)} · ${mins} min`
  if (method === 'CANCEL') {
    const t = `${g.name} is off your calendar`
    return sendInvite(p, { method, ics, subject: t, title: t, intro: 'You’re no longer in this WIG group, so its meetings have been taken off your calendar.', rows: [['Was', when]], ctaLabel: 'Open Agentship' })
  }
  const update = (g.invite_seq || 0) > 0
  const lower = often.replace(/^Every/, 'every')
  const t = leaderView ? (update ? `Updated: ${g.name}, which you lead` : `You lead ${g.name}, ${lower}`) : update ? `Updated: ${g.name}` : `Your WIG: ${g.name}, ${lower}`
  return sendInvite(p, {
    method, ics, subject: t, title: leaderView ? `You lead ${g.name}` : (update ? `${g.name} changed` : `You’re in the ${g.name}`),
    intro: leaderView
      ? `Here’s ${g.name} for your calendar. Press Start WIG in the Leader Portal when the meeting begins.`
      : `${g.name} meets ${lower} at ${timeLabel(time)}${leader ? ' with ' + (leader.first_name || fullName(leader)) : ''}. Come with your numbers, last week’s commitment, and this week’s. One tap on Yes puts every meeting on your calendar.${update ? ' This replaces the earlier invite.' : ''}`,
    rows: [['When', when], ['Starts', longDate(g.start_date)], ['Where', whereLabel(link)]],
    ctaLabel: leaderView ? 'Open the Leader Portal' : 'Open Coaching',
  })
}
async function wigInviteAll(g, method) {
  const mem = await sb(`cohort_members?cohort_id=eq.${g.id}&left_at=is.null&select=agent_id`) || []
  for (const m of mem) await wigInvite(g, m.agent_id, method)
  if (g.leader_id) await wigInvite(g, g.leader_id, method, true)
  return mem.length
}

export async function handleAdmin(action, req, profile, today) {
  if (profile.account_type !== 'admin') throw fail(403, 'Standards & Groups is for admins.')
  const b = req.body || {}

  if (action === 'admin') {
    const [groups, members, people, standards] = await Promise.all([
      sb('cohorts?select=*&order=active.desc,name.asc'),
      sb('cohort_members?select=id,cohort_id,agent_id,joined_at,left_at&order=joined_at.asc'),
      sb('profiles?select=id,first_name,last_name,account_type,division,fub_user_id,zoom_link&order=first_name.asc'),
      sb('standards?scope=eq.division&select=*&order=division.asc,effective_date.desc'),
    ])
    const name = id => { const p = (people || []).find(x => x.id === id); return p ? fullName(p) : 'Unknown' }
    const zoom = id => { const p = (people || []).find(x => x.id === id); return (p && p.zoom_link) || '' }
    return {
      today, canEdit: !profile.view_only,
      groups: (groups || []).map(g => ({
        id: g.id, name: g.name, division: g.division, leaderId: g.leader_id, leader: g.leader_id ? name(g.leader_id) : '',
        startDate: g.start_date, cadenceWeeks: g.cadence_weeks || 1, active: g.active,
        wigTime: g.wig_time ? String(g.wig_time).slice(0, 5) : '', wigMinutes: g.wig_minutes || 30, leaderZoom: g.leader_id ? zoom(g.leader_id) : '',
        members: (members || []).filter(m => m.cohort_id === g.id).map(m => ({ id: m.id, agentId: m.agent_id, name: name(m.agent_id), joined: m.joined_at, left: m.left_at })),
      })),
      leaders: (people || []).filter(p => ['leader', 'admin'].includes(p.account_type)).map(p => ({ id: p.id, name: fullName(p), type: p.account_type, zoom: p.zoom_link || '' })),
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
    if (b.wigTime && !isTime(b.wigTime)) throw fail(400, 'Pick a meeting time.')
    const minutes = int(b.wigMinutes || 30, 10, 120)
    const zoomLink = String(b.leaderZoom || '').trim().slice(0, 300)
    if (zoomLink && !/^https?:\/\/\S+$/i.test(zoomLink)) throw fail(400, 'Paste the whole Zoom link, starting with https://')
    const row = { name, division: b.division, leader_id: b.leaderId || null, start_date: b.startDate, wig_day: dow(b.startDate), cadence_weeks: cadence, active: b.active !== false, wig_time: b.wigTime || null, wig_minutes: minutes }
    // The Zoom link lives on the leader, for their WIG and their 1:1s.
    let zoomChanged = false
    if (b.leaderId) {
      const [l] = await sb(`profiles?id=eq.${encodeURIComponent(b.leaderId)}&select=zoom_link`) || []
      zoomChanged = (l?.zoom_link || '') !== zoomLink
      if (zoomChanged) await sb(`profiles?id=eq.${encodeURIComponent(b.leaderId)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ zoom_link: zoomLink || null }) })
    }
    let g
    if (b.id) {
      const [before] = await sb(`cohorts?id=eq.${encodeURIComponent(b.id)}&select=*`) || []
      if (!before) throw fail(404, 'Group not found.')
      const timing = ['start_date', 'cadence_weeks', 'leader_id', 'wig_minutes'].some(k => String(before[k] ?? '') !== String(row[k] ?? ''))
        || String(before.wig_time || '').slice(0, 5) !== String(row.wig_time || '') || zoomChanged
      const turnedOff = before.active && !row.active
      const seq = (before.invite_seq || 0) + (timing || turnedOff || (!before.active && row.active) ? 1 : 0)
      ;[g] = await sb(`cohorts?id=eq.${encodeURIComponent(b.id)}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...row, invite_seq: seq }) }) || []
      if (turnedOff) await wigInviteAll({ ...before, invite_seq: seq }, 'CANCEL')
      else if (row.active && row.wig_time && (timing || !before.active || !before.invites_sent_at)) {
        // A new leader takes the old leader's copy off their calendar.
        if (before.leader_id && before.leader_id !== row.leader_id) await wigInvite({ ...before, invite_seq: seq }, before.leader_id, 'CANCEL')
        const sent = g ? await wigInviteAll(g, 'REQUEST') : 0
        await sb(`cohorts?id=eq.${encodeURIComponent(b.id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ invites_sent_at: new Date().toISOString() }) })
        return { saved: true, invited: sent }
      }
    } else {
      ;[g] = await sb('cohorts', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) }) || []
      if (g && g.wig_time && g.leader_id) {
        await wigInvite(g, g.leader_id, 'REQUEST', true)
        await sb(`cohorts?id=eq.${g.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ invites_sent_at: new Date().toISOString() }) })
      }
    }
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
    // Their calendar: joining sends the repeating invite, leaving takes it off.
    const [g] = await sb(`cohorts?id=eq.${encodeURIComponent(b.cohortId)}&select=*`) || []
    if (g && g.active) await wigInvite(g, b.agentId, b.add ? 'REQUEST' : 'CANCEL')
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
