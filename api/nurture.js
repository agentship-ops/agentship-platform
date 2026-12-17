// api/nurture.js
// Win the Day. MOTIF nurtures are the only nurtures that count.
//
// Signed-in requests (Supabase token in the Authorization header):
//   GET  ?action=setup                 Command Center: scoreboard, chains, this week, prompt cards
//   GET  ?action=search&q=Jor          the agent's FUB contacts matching a name
//   GET  ?action=sheet&month=2026-12   the Win the Day sheet (saved months come back frozen)
//   POST { action: 'save', ... }       log a MOTIF nurture and update the lead in FUB
//   GET  ?action=signals               Who to call today: up to 5 high-intent people not on today's lists
//   POST { action: 'signal_outcome' }  log what happened with one of them; they drop off until tomorrow
// Scheduled (x-push-secret header):
//   POST ?action=freeze                on the 1st, save last month's sheet for every agent
//   POST ?action=remind                Thursday 5 PM, push a reminder to anyone short of 15
//   POST ?action=snapshot              weekday mornings, save each agent's Clear Daily lists (for "Missed yesterday")
//   GET  ?action=loop                  Close the Loop: quick fixes found in Follow Up Boss
//   POST { action: 'loop_fix', ... }   fix one (moves a lead's stage after an appointment)
//
// Writing to FUB: the agent's own key (Vercel FUB_KEY_FIRSTLAST) once FUB confirms it's theirs,
// otherwise the team key with "Nurture logged by <Agent>" on the note's first line.
// Only the stage and timeframe are ever changed on a person. Never emails, phones or tags.

import webpush from 'web-push'
import {
  env, fub, sb, personFromRequest, easternToday, addDays, weekStart, windowStart, agentKey, nextStage,
  settingsRow, canUse, ORDER, CADENCE, OUTCOMES, linkFubUser,
} from './_wtd/core.js'
import { board } from './_wtd/board.js'
import { buildSheet, savedMonths, frozenSheet, freezeLastMonth } from './_wtd/sheet.js'
import { currentCommitment } from './_wtd/wig.js'
import { whoToCall, handledToday, snapshotLists } from './_wtd/signals.js'
import { closeTheLoop, fixStage } from './_wtd/loop.js'

const FIRST_MONTH = '2026-12' // MOTIF nurtures started here; earlier months have no nurture data.

export default async function handler(req, res) {
  const { sbUrl, sbKey, teamKey } = env()
  if (!sbUrl || !sbKey || !teamKey) return res.status(500).json({ error: 'Server is missing its settings.' })
  const action = (req.query.action || (req.body && req.body.action) || '').toString()
  const today = easternToday()

  try {
    const settings = await settingsRow()

    // Scheduled jobs.
    if (action === 'freeze' || action === 'remind' || action === 'snapshot') {
      if (!req.headers['x-push-secret'] || req.headers['x-push-secret'] !== process.env.PUSH_HOOK_SECRET) return res.status(401).json({ error: 'Unauthorized' })
      if (action === 'freeze') {
        return res.status(200).json(await freezeLastMonth(today))
      }
      if (action === 'snapshot') {
        const people = await sb('profiles?fub_user_id=not.is.null&select=id,first_name,last_name,fub_user_id') || []
        let saved = 0
        for (const p of people) {
          const mine = await agentKey(p)
          if (!mine.key) continue
          try { await snapshotLists(p.id, mine.key, today); saved++ } catch (e) { console.log('snapshot failed for', p.first_name, e.message) }
        }
        return res.status(200).json({ saved })
      }
      return res.status(200).json(await remind(today, settings))
    }

    const profile = await linkFubUser(await personFromRequest(req))
    if (!profile) return res.status(401).json({ error: 'Please sign in again.' })
    const allowed = canUse(profile, settings)

    if (action === 'setup') {
      if (!allowed) return res.status(200).json({ canUse: false, live: !!settings.motif_live, problem: profile.linkProblem || (!profile.fub_user_id ? 'no Follow Up Boss user number on this account' : profile.view_only ? 'view-only account' : 'not turned on yet') })
      const [tf, b, wig] = await Promise.all([
        fub(teamKey, 'GET', 'timeframes?limit=100'), board(profile, today, teamKey),
        currentCommitment(profile, today).catch(() => null), // a WIG problem never blocks the Command Center
      ])
      return res.status(200).json({
        canUse: true, live: !!settings.motif_live, today,
        practice: today < settings.counting_starts, countingStarts: settings.counting_starts,
        name: profile.first_name || '',
        timeframes: (tf.timeframes || []).map(t => ({ id: t.id, name: t.timeframe })),
        ...b,
        wig,
      })
    }

    if (action === 'sheet') {
      // Leaders can open an agent's sheet with &agent=<profile id>.
      let who = profile
      const other = (req.query.agent || '').toString()
      if (other && other !== profile.id) {
        if (!['leader', 'admin'].includes(profile.account_type)) return res.status(403).json({ error: 'Not allowed.' })
        const r = await sb(`profiles?id=eq.${encodeURIComponent(other)}&select=id,first_name,last_name,fub_user_id,division`)
        if (!r || !r[0]) return res.status(404).json({ error: 'Agent not found.' })
        who = r[0]
      }
      const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : today.slice(0, 7)
      // Every month from the first Win the Day month to now, newest first.
      const saved = await savedMonths(who.id)
      const months = []
      for (let m = today.slice(0, 7); m >= FIRST_MONTH; m = addDays(m + '-01', -1).slice(0, 7)) months.push(m)
      const frozen = month < today.slice(0, 7) ? await frozenSheet(who.id, month) : null
      const sheet = frozen || await buildSheet(who, month, today)
      return res.status(200).json({
        agent: `${who.first_name || ''} ${who.last_name || ''}`.trim(),
        current: today.slice(0, 7), months, saved, frozen: !!frozen, practice: (month + '-01') < settings.counting_starts, sheet,
      })
    }

    if (!allowed) return res.status(403).json({ error: 'Logging nurtures isn’t turned on for you yet.' })

    if (action === 'search') {
      const q = (req.query.q || '').toString().trim()
      if (q.length < 2) return res.status(200).json({ people: [] })
      const mine = await agentKey(profile)
      const data = await fub(mine.key || teamKey, 'GET', 'people?name=' + encodeURIComponent(q) + '&limit=15&fields=id,name,stage,timeframeId,assignedUserId')
      let people = (data && data.people) || []
      if (!mine.key) people = people.filter(p => String(p.assignedUserId) === String(profile.fub_user_id))
      const ids = people.map(p => p.id)
      const taken = ids.length ? await sb(`nurtures?fub_person_id=in.(${ids.join(',')})&nurture_date=gte.${windowStart(today, settings)}&select=fub_person_id`) || [] : []
      const done = new Set(taken.map(t => String(t.fub_person_id)))
      return res.status(200).json({ people: people.map(p => ({ id: p.id, name: p.name, stage: p.stage, timeframeId: p.timeframeId, alreadyNurtured: done.has(String(p.id)) })) })
    }

    if (action === 'person') {
      // One contact, for opening MOTIF from a "Was this a nurture?" card.
      const id = Number(req.query.id)
      const mine = await agentKey(profile)
      const p = await fub(mine.key || teamKey, 'GET', `people/${id}?fields=id,name,stage,timeframeId`)
      return res.status(200).json({ person: { id: p.id, name: p.name, stage: p.stage, timeframeId: p.timeframeId } })
    }

    if (action === 'signals') {
      if (!allowed) return res.status(200).json({ signals: [] })
      const mine = await agentKey(profile)
      if (!mine.key) return res.status(200).json({ signals: [], needsKey: true })
      const out = await whoToCall({ key: mine.key, teamKey, fubUserId: profile.fub_user_id, agentId: profile.id, today, handled: await handledToday(profile.id, today), audit: profile.account_type === 'admin' })
      console.log('signals', profile.first_name, 'shown:', out.signals.length)
      return res.status(200).json({ signals: out.signals, lists: out.lists })
    }

    if (action === 'loop') {
      if (!allowed) return res.status(200).json({ items: [] })
      const mine = await agentKey(profile)
      return res.status(200).json(await closeTheLoop({ profile, key: mine.key || teamKey, today }))
    }

    if (action === 'loop_fix' && req.method === 'POST') {
      if (!allowed) return res.status(403).json({ error: 'Not turned on for you yet.' })
      const mine = await agentKey(profile)
      return res.status(200).json(await fixStage({ profile, key: mine.key || teamKey, mineOk: !!mine.key, body: req.body || {} }))
    }

    if (action === 'signal_outcome' && req.method === 'POST') {
      const b = req.body || {}
      const outcome = ['nurture', 'appointment', 'talked', 'no_answer'].includes(b.outcome) ? b.outcome : null
      if (!allowed || !outcome || !Number(b.personId)) return res.status(400).json({ error: 'Missing the person or the outcome.' })
      await sb('call_signal_log', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
        agent_id: profile.id, fub_person_id: Number(b.personId), day: today, tag: (b.tag || '').toString().slice(0, 40), outcome,
        deal_created: typeof b.dealCreated === 'boolean' ? b.dealCreated : null,
      }) })
      return res.status(200).json({ saved: true })
    }

    if (action === 'save' && req.method === 'POST') return res.status(200).json(await save(req.body || {}, profile, settings, today, teamKey))

    return res.status(400).json({ error: 'Unknown request.' })
  } catch (e) {
    return res.status(e.status || 500).json({ error: String(e.message || e) })
  }
}

function fail(status, message) { const e = new Error(message); e.status = status; return e }

async function save(b, profile, settings, today, teamKey) {
  const personId = Number(b.personId)
  const why = (b.why || '').toString().trim()
  const timeframeId = Number(b.timeframeId)
  const outcome = b.outcome
  if (!personId || !why || !timeframeId || !OUTCOMES[outcome] || b.opportunity !== true || b.info !== true) throw fail(400, 'All five MOTIF boxes are needed to count a nurture.')

  const already = await sb(`nurtures?fub_person_id=eq.${personId}&nurture_date=gte.${windowStart(today, settings)}&select=id&limit=1`)
  if (already && already.length) throw fail(409, 'This person was already counted as a nurture in the last 365 days.')

  const mine = await agentKey(profile)
  const key = mine.key || teamKey
  const agentName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim()
  const person = await fub(key, 'GET', `people/${personId}?fields=id,name,stage,timeframeId,assignedUserId,tags`)
  // Read only: is this person on the agent's initial list (tag "[Agent Name] Initial List")? Used for the Phase 2 prompt.
  const onInitialList = (person.tags || []).some(t => String(t).trim().toLowerCase() === `${agentName} initial list`.toLowerCase())
  if (!mine.key && String(person.assignedUserId) !== String(profile.fub_user_id) && profile.account_type !== 'admin') throw fail(403, 'That contact isn’t assigned to you in Follow Up Boss.')

  const tf = ((await fub(teamKey, 'GET', 'timeframes?limit=100')).timeframes || []).find(t => t.id === timeframeId)
  if (!tf) throw fail(400, 'That timeframe isn’t in Follow Up Boss.')

  const stageBefore = person.stage || null
  const newStage = nextStage(stageBefore, outcome)
  const stageAfter = newStage || stageBefore
  const isCurrentClient = ORDER.indexOf((stageAfter || '').toLowerCase()) >= ORDER.indexOf('showing homes')

  const update = {}
  if (newStage) update.stage = newStage
  if (!isCurrentClient && person.timeframeId !== timeframeId) update.timeframeId = timeframeId
  if (Object.keys(update).length) await fub(key, 'PUT', `people/${personId}`, update)

  const cad = CADENCE[timeframeId] || null
  const lines = [
    mine.key ? '' : `Nurture logged by ${agentName} · Agentship`,
    'M · Motivation: ' + why,
    'O · Opportunity: Not working with another agent',
    'T · Timeline: ' + tf.timeframe,
    'I · Info: Phone and email confirmed',
    'F · Follow-up: ' + OUTCOMES[outcome] + ((stageAfter || '').toLowerCase() === 'nurture' && cad ? ' · ' + cad[0] : ''),
  ]
  const note = await fub(key, 'POST', 'notes', { personId, subject: 'Nurture (MOTIF)', body: lines.filter(Boolean).join('\n'), isHtml: false })

  await sb('nurtures', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      agent_id: profile.id, fub_user_id: Number(profile.fub_user_id), fub_person_id: personId, person_name: person.name,
      nurture_date: today, week_bucket_start: weekStart(today),
      source: ['command_center', 'sheet', 'call_prompt', 'signal'].includes(b.source) ? b.source : 'command_center',
      motif: { why, opportunity: true, info: true, timeframe: tf.timeframe, outcome },
      fub_timeframe_id: timeframeId, fub_timeframe: tf.timeframe,
      outcome: outcome === 'appt' ? 'appointment_set' : outcome === 'keep' ? 'keep_in_touch' : 'already_working',
      fub_stage_before: stageBefore, fub_stage_after: stageAfter,
      fub_note_id: note && note.id ? note.id : null,
      written_as: mine.key ? 'agent' : 'fallback:' + mine.reason,
      on_initial_list: onInitialList,
    }),
  })
  // Any open "Was this a nurture?" cards for this person are now answered.
  await sb(`nurture_prompts?agent_id=eq.${profile.id}&fub_person_id=eq.${personId}&status=eq.pending`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'confirmed', resolved_at: new Date().toISOString() }),
  })

  let list = cad ? cad[1] : null
  const low = (stageAfter || '').toLowerCase()
  if (low === 'appointment set' || low === 'met with customer' || low === 'spoke with customer') list = 'Watch Leads'
  if (isCurrentClient) list = 'Current Clients'
  return {
    saved: true, person: person.name, personId, stageBefore, stageAfter, stageChanged: !!newStage,
    timeframe: isCurrentClient ? null : tf.timeframe, smartList: list,
    writtenAs: mine.key ? 'agent' : 'fallback', appointment: outcome === 'appt',
  }
}

// Thursday 5 PM: anyone short of 15 this week gets a push, unless they turned it off.
async function remind(today, settings) {
  if (!settings.motif_live) return { skipped: 'Not live yet.' }
  const start = weekStart(today)
  const people = await sb('profiles?fub_user_id=not.is.null&select=id,first_name') || []
  const counts = await sb(`nurtures?week_bucket_start=eq.${start}&select=agent_id`) || []
  const prefs = await sb('notification_prefs?select=user_id,win_the_day') || []
  const off = new Set(prefs.filter(p => p.win_the_day === false).map(p => p.user_id))
  webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VITE_VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)
  let sent = 0
  for (const p of people) {
    if (off.has(p.id)) continue
    const n = counts.filter(c => c.agent_id === p.id).length
    if (n >= 15) continue
    const subs = await sb(`push_subscriptions?user_id=eq.${p.id}&select=endpoint,p256dh,auth`) || []
    const body = JSON.stringify({ title: 'Win the Day', body: `${15 - n} more nurtures to earn Friday morning.`, url: '/dashboard' })
    for (const s of subs) {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body); sent++ } catch (e) { /* stale subscription */ }
    }
  }
  return { sent }
}
