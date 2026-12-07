// api/wig.js
// WIG meetings. Signed-in requests only (Supabase token in the Authorization header).
//
//   GET  ?action=leader[&cohort=<id>][&date=YYYY-MM-DD]   the leader's WIG: the group's numbers, commitments, flags, health
//   GET  ?action=agent[&date=YYYY-MM-DD]                  the agent's WIG view: their numbers, commitments, the room
//   POST { action: 'save', cohortId, agentId, meetingDate, win?, lesson?, commitment? }
//   POST { action: 'mark', cohortId, agentId, meetingDate, result }    result: done | missed | cause | null
//   POST { action: 'start' | 'cancel' | 'restore', cohortId, meetingDate, reason? }
//
// Who can do what:
//   Leaders see and run the groups they lead; admins see every group. View-only accounts can look, not change.
//   An agent can write their own win, lesson and commitment for their group's current meeting only.
//   Only the group's leader (or an admin) marks commitments kept or missed, and starts or calls off a meeting.

import { env, sb, personFromRequest, easternToday } from './_wtd/core.js'
import { cohortsFor, meetingBoard, nextMeeting, statusOf, commitmentStates } from './_wtd/wig.js'

const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '')
const clip = (s, n = 500) => (s == null ? null : String(s).trim().slice(0, n) || null)
function fail(status, message) { const e = new Error(message); e.status = status; return e }

export default async function handler(req, res) {
  const { sbUrl, sbKey } = env()
  if (!sbUrl || !sbKey) return res.status(500).json({ error: 'Server is missing its settings.' })
  const action = (req.query.action || (req.body && req.body.action) || '').toString()
  const today = easternToday()

  try {
    const profile = await personFromRequest(req)
    if (!profile) return res.status(401).json({ error: 'Please sign in again.' })
    const isLeader = ['leader', 'admin'].includes(profile.account_type)
    const canEdit = isLeader && !profile.view_only

    if (action === 'leader') {
      if (!isLeader) throw fail(403, 'Running a WIG is for leaders.')
      const groups = await cohortsFor(profile)
      if (!groups.length) return res.status(200).json({ groups: [], canEdit, today })
      const cohort = groups.find(g => g.id === req.query.cohort) || groups[0]
      const date = isDate(req.query.date) ? req.query.date : nextMeeting(cohort, today)
      const board = await meetingBoard(cohort, date, today)
      return res.status(200).json({ today, canEdit, groups: groups.map(g => ({ id: g.id, name: g.name })), ...board })
    }

    if (action === 'agent') {
      const mem = await sb(`cohort_members?agent_id=eq.${profile.id}&left_at=is.null&select=cohort_id`) || []
      const groups = mem.length ? await sb(`cohorts?id=in.(${mem.map(m => m.cohort_id).join(',')})&active=eq.true&select=*`) || [] : []
      const cohort = groups[0]
      if (!cohort) return res.status(200).json({ inGroup: false, today })
      const current = nextMeeting(cohort, today)
      const date = isDate(req.query.date) && req.query.date <= current ? req.query.date : current
      const board = await meetingBoard(cohort, date, today)
      const me = board.rows.find(r => r.id === profile.id)
      // Agents see the room's numbers only: no one else's commitments, wins, lessons or status.
      const room = board.rows.map(r => ({ id: r.id, name: r.id === profile.id ? 'You' : r.first, numbers: r.numbers }))
      const mine = await sb(`wig_commitments?agent_id=eq.${profile.id}&cohort_id=eq.${cohort.id}&commitment=not.is.null&select=meeting_date,commitment,result&order=meeting_date.desc&limit=12`) || []
      return res.status(200).json({
        inGroup: true, today,
        cohort: board.cohort, meeting: board.meeting, range: board.range, meetings: board.meetings.filter(m => m.date <= current),
        canWrite: date === current && !board.meeting.cancelled,
        readOrder: me ? board.rows.indexOf(me) + 1 : null,
        me: me || null,
        history: mine.map(c => ({ meetingDate: c.meeting_date, text: c.commitment, result: c.result })),
        room,
      })
    }

    if (req.method !== 'POST') throw fail(400, 'Unknown request.')
    const b = req.body || {}
    if (!isDate(b.meetingDate) || !b.cohortId) throw fail(400, 'Missing the group or meeting date.')
    const [cohort] = await sb(`cohorts?id=eq.${encodeURIComponent(b.cohortId)}&select=*`) || []
    if (!cohort) throw fail(404, 'Group not found.')
    const leadsIt = canEdit && (profile.account_type === 'admin' || cohort.leader_id === profile.id)

    if (action === 'save') {
      const agentId = b.agentId || profile.id
      const self = agentId === profile.id
      if (self && !leadsIt) {
        const [m] = await sb(`cohort_members?cohort_id=eq.${cohort.id}&agent_id=eq.${profile.id}&left_at=is.null&select=id`) || []
        if (!m) throw fail(403, 'You’re not in this group.')
        if (b.meetingDate !== nextMeeting(cohort, today)) throw fail(403, 'This meeting is closed. Your leader can still change it.')
      } else if (!leadsIt) throw fail(403, 'Only the group’s leader can change this.')
      const fields = {}
      for (const k of ['win', 'lesson', 'commitment']) if (k in b) fields[k] = clip(b[k])
      if ('commitment' in fields) fields.commitment_by = profile.id
      fields.updated_at = new Date().toISOString()
      await sb('wig_commitments?on_conflict=cohort_id,agent_id,meeting_date', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ cohort_id: cohort.id, agent_id: agentId, meeting_date: b.meetingDate, ...fields }),
      })
      return res.status(200).json({ saved: true })
    }

    if (!leadsIt) throw fail(403, 'Only the group’s leader can do that.')

    if (action === 'mark') {
      const result = b.result == null ? null : String(b.result)
      if (result !== null && !['done', 'missed', 'cause'].includes(result)) throw fail(400, 'Unknown result.')
      const rows = await sb(`wig_commitments?cohort_id=eq.${cohort.id}&agent_id=eq.${encodeURIComponent(b.agentId)}&meeting_date=eq.${b.meetingDate}`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ result, result_by: result ? profile.id : null, result_at: result ? new Date().toISOString() : null, updated_at: new Date().toISOString() }),
      })
      if (!rows || !rows.length) throw fail(404, 'There’s no commitment from that meeting to mark.')
      // Send back the agent's updated status so the row can refresh.
      const mine = await sb(`wig_commitments?cohort_id=eq.${cohort.id}&agent_id=eq.${encodeURIComponent(b.agentId)}&select=*`) || []
      const cancelled = new Set(((await sb(`wig_meetings?cohort_id=eq.${cohort.id}&cancelled=eq.true&select=meeting_date`)) || []).map(m => m.meeting_date))
      return res.status(200).json({ saved: true, status: statusOf(commitmentStates(mine, cohort, cancelled, today), today) })
    }

    if (action === 'start' || action === 'cancel' || action === 'restore') {
      const row = { cohort_id: cohort.id, meeting_date: b.meetingDate }
      if (action === 'start') Object.assign(row, { started_at: new Date().toISOString(), started_by: profile.id, cancelled: false })
      if (action === 'cancel') Object.assign(row, { cancelled: true, cancelled_reason: clip(b.reason, 200) })
      if (action === 'restore') Object.assign(row, { cancelled: false, cancelled_reason: null })
      await sb('wig_meetings?on_conflict=cohort_id,meeting_date', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(row),
      })
      return res.status(200).json({ saved: true })
    }

    throw fail(400, 'Unknown request.')
  } catch (e) {
    return res.status(e.status || 500).json({ error: String(e.message || e) })
  }
}
