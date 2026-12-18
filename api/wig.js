// api/wig.js
// WIG meetings. Signed-in requests only (Supabase token in the Authorization header).
//
//   GET  ?action=leader[&cohort=<id>][&date=YYYY-MM-DD]   the leader's WIG: the group's numbers, commitments, flags, health
//   GET  ?action=agent[&date=YYYY-MM-DD][&agent=<id>]     the agent's WIG view: their numbers, commitments, the room
//                                                         (leaders and admins can open any agent's view with &agent)
//   GET  ?action=people                                   leaders and admins: everyone they can view, by group
//   GET  ?action=stats&cohort=<id>[&date=YYYY-MM-DD]      leaders and admins: year-to-date Leaderboard and Conversion Metrics
//   POST { action: 'save', cohortId, agentId, meetingDate, win?, lesson?, commitment? }
//   POST { action: 'mark', cohortId, agentId, meetingDate, result }    result: done | missed | cause | null
//   POST { action: 'start' | 'end' | 'cancel' | 'restore', cohortId, meetingDate, reason? }
//   1:1s: every action starting with "oo" (see api/_wtd/oneonone-api.js)
//   Standards & Groups: every action starting with "admin" (see api/_wtd/admin-api.js)
//
// Who can do what:
//   Leaders see and run the groups they lead; admins see every group. View-only accounts can look, not change.
//   An agent can write their own win, lesson and commitment for their group's current meeting only,
//   until the leader presses Start WIG (Dec 18, 2026). Agents see only their own WIG, never anyone else's.
//   Only the group's leader (or an admin) marks commitments kept or missed, and starts or calls off a meeting.

import { env, sb, personFromRequest, easternToday } from './_wtd/core.js'
import { cohortsFor, meetingBoard, nextMeeting, statusOf, commitmentStates } from './_wtd/wig.js'
import { handleOneOnOne, remindPrep, cancelUnprepped } from './_wtd/oneonone-api.js'
import { handleAdmin } from './_wtd/admin-api.js'
import { remindWig, winToOneOnOne, wigStats } from './_wtd/wigprep.js'

const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '')
const clip = (s, n = 500) => (s == null ? null : String(s).trim().slice(0, n) || null)
function fail(status, message) { const e = new Error(message); e.status = status; return e }

export default async function handler(req, res) {
  const { sbUrl, sbKey } = env()
  if (!sbUrl || !sbKey) return res.status(500).json({ error: 'Server is missing its settings.' })
  const action = (req.query.action || (req.body && req.body.action) || '').toString()
  const today = easternToday()

  try {
    // Scheduled: the hourly 1:1 prep reminder.
    if (action === 'oo_remind') {
      if (!req.headers['x-push-secret'] || req.headers['x-push-secret'] !== process.env.PUSH_HOOK_SECRET) return res.status(401).json({ error: 'Unauthorized' })
      const [reminded, called, wig] = await Promise.all([remindPrep(), cancelUnprepped(), remindWig()])
      return res.status(200).json({ reminded, called, wig })
    }

    const profile = await personFromRequest(req)
    if (!profile) return res.status(401).json({ error: 'Please sign in again.' })
    const isLeader = ['leader', 'admin'].includes(profile.account_type)
    const canEdit = isLeader && !profile.view_only

    if (action.startsWith('oo')) return res.status(200).json(await handleOneOnOne(action, req, profile, today))
    if (action.startsWith('admin')) return res.status(200).json(await handleAdmin(action, req, profile, today))

    if (action === 'leader') {
      if (!isLeader) throw fail(403, 'Running a WIG is for leaders.')
      const groups = await cohortsFor(profile)
      if (!groups.length) return res.status(200).json({ groups: [], canEdit, today })
      const cohort = groups.find(g => g.id === req.query.cohort) || groups[0]
      const date = isDate(req.query.date) ? req.query.date : nextMeeting(cohort, today)
      const board = await meetingBoard(cohort, date, today)
      return res.status(200).json({ today, canEdit, groups: groups.map(g => ({ id: g.id, name: g.name })), ...board })
    }

    if (action === 'stats') {
      if (!isLeader) throw fail(403, 'Not allowed.')
      const groups = await cohortsFor(profile)
      const cohort = groups.find(g => g.id === req.query.cohort)
      if (!cohort) throw fail(404, 'Group not found.')
      const through = isDate(req.query.date) && req.query.date < today ? req.query.date : today
      return res.status(200).json(await wigStats(cohort, through))
    }

    if (action === 'people') {
      if (!isLeader) throw fail(403, 'Not allowed.')
      const { groups } = await viewable(profile)
      return res.status(200).json({ self: profile.id, groups })
    }

    if (action === 'agent') {
      // Leaders and admins can open any agent's view. Everyone else sees their own.
      let who = profile
      const asked = (req.query.agent || '').toString()
      if (asked && asked !== profile.id) {
        if (!isLeader) throw fail(403, 'Not allowed.')
        const { ids } = await viewable(profile)
        if (!ids.has(asked)) throw fail(403, 'You can’t view that agent.')
        const [p] = await sb(`profiles?id=eq.${encodeURIComponent(asked)}&select=id,first_name,last_name`) || []
        if (!p) throw fail(404, 'Agent not found.')
        who = p
      }
      const self = who.id === profile.id
      const mem = await sb(`cohort_members?agent_id=eq.${who.id}&left_at=is.null&select=cohort_id`) || []
      const groups = mem.length ? await sb(`cohorts?id=in.(${mem.map(m => m.cohort_id).join(',')})&active=eq.true&select=*`) || [] : []
      const cohort = groups[0]
      if (!cohort) return res.status(200).json({ inGroup: false, today, self, name: who.first_name || '' })
      const current = nextMeeting(cohort, today)
      const date = isDate(req.query.date) && req.query.date <= current ? req.query.date : current
      const board = await meetingBoard(cohort, date, today)
      const me = board.rows.find(r => r.id === who.id)
      // Agents see only their own WIG (Dec 18, 2026): no one else's numbers, commitments, wins or lessons.
      const mine = await sb(`wig_commitments?agent_id=eq.${who.id}&cohort_id=eq.${cohort.id}&commitment=not.is.null&select=meeting_date,commitment,result&order=meeting_date.desc&limit=12`) || []
      return res.status(200).json({
        inGroup: true, today, self, name: who.first_name || '',
        cohort: board.cohort, meeting: board.meeting, range: board.range, meetings: board.meetings.filter(m => m.date <= current),
        current,
        // Viewing someone else is look-only here; leaders change things in WIG. Prep locks at Start WIG.
        canWrite: self && date === current && !board.meeting.cancelled && !board.meeting.started,
        readOrder: me ? board.rows.indexOf(me) + 1 : null,
        me: me ? { numbers: me.numbers, last: me.last, now: me.now, status: me.status } : null,
        history: mine.map(c => ({ meetingDate: c.meeting_date, text: c.commitment, result: c.result })),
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
        const [mt] = await sb(`wig_meetings?cohort_id=eq.${cohort.id}&meeting_date=eq.${b.meetingDate}&select=started_at,cancelled`) || []
        if (mt && mt.started_at) throw fail(403, 'The WIG has started. Your leader has your prep and can change it during the meeting.')
        if (mt && mt.cancelled) throw fail(403, 'This WIG was called off.')
      } else if (!leadsIt) throw fail(403, 'Only the group’s leader can change this.')
      const fields = {}
      for (const k of ['win', 'lesson', 'commitment']) if (k in b) fields[k] = clip(b[k])
      // Who typed each box, so the leader's screen can show what the agent filled in before the WIG.
      if ('win' in fields) fields.win_by = fields.win ? profile.id : null
      if ('lesson' in fields) fields.lesson_by = fields.lesson ? profile.id : null
      if ('commitment' in fields) fields.commitment_by = profile.id
      fields.updated_at = new Date().toISOString()
      await sb('wig_commitments?on_conflict=cohort_id,agent_id,meeting_date', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ cohort_id: cohort.id, agent_id: agentId, meeting_date: b.meetingDate, ...fields }),
      })
      // The win also fills a blank "One professional win" on a 1:1 within 7 days.
      if (fields.win) await winToOneOnOne(agentId, b.meetingDate, fields.win)
      return res.status(200).json({ saved: true })
    }

    if (!leadsIt) throw fail(403, 'Only the group’s leader can do that.')

    if (action === 'mark') {
      const result = b.result == null ? null : String(b.result)
      if (result !== null && !['done', 'missed', 'cause'].includes(result)) throw fail(400, 'Unknown result.')
      const rows = await sb(`wig_commitments?cohort_id=eq.${cohort.id}&agent_id=eq.${encodeURIComponent(b.agentId)}&meeting_date=eq.${b.meetingDate}`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ result, result_by: result ? profile.id : null, result_at: result ? new Date().toISOString() : null, ...(result === 'cause' && 'reason' in b ? { cause_reason: clip(b.reason, 300) } : result !== 'cause' ? { cause_reason: null } : {}), updated_at: new Date().toISOString() }),
      })
      if (!rows || !rows.length) throw fail(404, 'There’s no commitment from that meeting to mark.')
      // Send back the agent's updated status so the row can refresh.
      const mine = await sb(`wig_commitments?cohort_id=eq.${cohort.id}&agent_id=eq.${encodeURIComponent(b.agentId)}&select=*`) || []
      const cancelled = new Set(((await sb(`wig_meetings?cohort_id=eq.${cohort.id}&cancelled=eq.true&select=meeting_date`)) || []).map(m => m.meeting_date))
      return res.status(200).json({ saved: true, status: statusOf(commitmentStates(mine, cohort, cancelled, today), today) })
    }

    if (action === 'start' || action === 'end' || action === 'cancel' || action === 'restore') {
      const row = { cohort_id: cohort.id, meeting_date: b.meetingDate }
      if (action === 'start') Object.assign(row, { started_at: new Date().toISOString(), started_by: profile.id, cancelled: false })
      if (action === 'end') Object.assign(row, { ended_at: new Date().toISOString(), ended_by: profile.id })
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

// Everyone a leader or admin can view: members of the groups they can see, plus (for admins)
// every agent linked to Follow Up Boss who isn't in a group yet.
async function viewable(profile) {
  const groups = await cohortsFor(profile)
  const mem = groups.length ? await sb(`cohort_members?cohort_id=in.(${groups.map(g => g.id).join(',')})&left_at=is.null&select=cohort_id,agent_id`) || [] : []
  const extra = profile.account_type === 'admin' ? await sb('profiles?or=(fub_user_id.not.is.null,division.not.is.null)&select=id') || [] : []
  const idList = [...new Set([...mem.map(m => m.agent_id), ...extra.map(p => p.id)])]
  const people = idList.length ? await sb(`profiles?id=in.(${idList.join(',')})&select=id,first_name,last_name`) || [] : []
  const name = id => { const p = people.find(x => x.id === id); return p ? `${p.first_name || ''} ${p.last_name || ''}`.trim() : '' }
  const byName = (a, b) => a.name.localeCompare(b.name)
  const inGroup = new Set(mem.map(m => m.agent_id))
  const out = groups.map(g => ({ id: g.id, name: g.name, people: mem.filter(m => m.cohort_id === g.id).map(m => ({ id: m.agent_id, name: name(m.agent_id) })).sort(byName) }))
  const others = idList.filter(id => !inGroup.has(id)).map(id => ({ id, name: name(id) })).filter(p => p.name).sort(byName)
  if (others.length) out.push({ id: 'none', name: 'Not in a WIG group', people: others })
  return { groups: out, ids: new Set(idList) }
}
