// api/_wtd/loop.js
// Close the Loop on the Command Center (Dec 16, 2026): quick fixes so Follow Up Boss stays right.
// ("Was this a nurture?" call prompts come from /api/nurture?action=setup, as before.)
//   stage   an appointment was set or gone on, but the lead's stage never moved past Nurture
//   closing a deal is past its projected closing date and still isn't closed
//   gci     a closed deal with no GCI filled in, so My Business and the Leaderboard can't count it
// Each one clears on its own once it's fixed in Follow Up Boss.

import { fub, sb, addDays, ORDER } from './core.js'

const LOOKBACK_DAYS = 30
const day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

// FUB's own spelling of a stage, so we write it back exactly as FUB has it.
async function stageNames(key) {
  const r = await fub(key, 'GET', 'stages?limit=100').catch(() => null)
  const map = {}
  ;((r && r.stages) || []).forEach(s => { map[String(s.name).toLowerCase()] = s.name })
  return map
}

export async function closeTheLoop({ profile, key, today }) {
  if (!profile.fub_user_id) return { items: [] }
  const base = `leaderboard_deals?owner_fub_user_id=eq.${profile.fub_user_id}`
  const fields = 'fub_deal_id,fub_person_id,client_name,side,status,appt_set_date,appt_met_date,signed_date,under_contract_date,closed_date,agent_gci'
  let deals
  try { deals = await sb(`${base}&select=${fields},projected_close_date`) || [] } catch (e) { deals = await sb(`${base}&select=${fields}`) || [] }
  const items = []
  const since = addDays(today, -LOOKBACK_DAYS)
  const yearStart = today.slice(0, 4) + '-01-01'

  // 1. Appointment set or gone on, stage still behind.
  const appts = deals.filter(d => d.fub_person_id && !d.signed_date && !d.under_contract_date && !d.closed_date
    && ((d.appt_met_date && d.appt_met_date >= since && d.appt_met_date <= today) || (d.appt_set_date && d.appt_set_date >= since && d.appt_set_date <= today)))
  if (appts.length) {
    const ids = [...new Set(appts.map(d => d.fub_person_id))]
    const people = {}
    for (let i = 0; i < ids.length; i += 50) {
      const r = await fub(key, 'GET', `people?id=${ids.slice(i, i + 50).join(',')}&limit=50&fields=id,name,stage`).catch(() => null)
      ;((r && r.people) || []).forEach(p => { people[p.id] = p })
    }
    const names = await stageNames(key)
    const seen = new Set()
    appts.forEach(d => {
      const p = people[d.fub_person_id]
      if (!p || seen.has(p.id)) return
      const cur = String(p.stage || '').toLowerCase()
      if (['trash', 'closed', 'database'].includes(cur)) return
      const met = !!d.appt_met_date
      const target = met ? 'met with customer' : 'appointment set'
      const ci = ORDER.indexOf(cur), ti = ORDER.indexOf(target)
      if (ci !== -1 && ci >= ti) return
      seen.add(p.id)
      const label = names[target] || (met ? 'Met With Customer' : 'Appointment Set')
      items.push({
        id: `stage-${p.id}`, kind: 'stage', personId: p.id, name: p.name || d.client_name || 'Client',
        title: 'Update the stage',
        why: `${met ? 'You met on' : 'Appointment set on'} ${day(met ? d.appt_met_date : d.appt_set_date)}, and the stage is still ${p.stage || 'blank'}.`,
        fix: { label: `Move to ${label}`, stage: label },
      })
    })
  }

  // 2. Past the projected closing date, still not closed.
  deals.filter(d => d.under_contract_date && !d.closed_date && d.projected_close_date && d.projected_close_date < today && !/archiv|delet/i.test(d.status || ''))
    .forEach(d => items.push({
      id: `closing-${d.fub_deal_id}`, kind: 'closing', personId: d.fub_person_id, name: d.client_name || 'Client',
      title: 'Past the closing date',
      why: `Closing was ${day(d.projected_close_date)}, and the deal still isn’t marked closed. Close it, or move the closing date.`,
    }))

  // 3. Closed this year with no GCI.
  deals.filter(d => d.closed_date && d.closed_date >= yearStart && d.agent_gci == null)
    .forEach(d => items.push({
      id: `gci-${d.fub_deal_id}`, kind: 'gci', personId: d.fub_person_id, name: d.client_name || 'Client',
      title: 'Add your GCI',
      why: `Closed ${day(d.closed_date)} with no GCI filled in, so My Business and the Leaderboard can’t count it.`,
    }))

  return { items }
}

// The one fix done from the card: move a lead to Appointment Set or Met With Customer.
export async function fixStage({ profile, key, mineOk, body }) {
  const personId = Number(body.personId)
  const stage = String(body.stage || '')
  if (!personId || !['appointment set', 'met with customer'].includes(stage.toLowerCase())) {
    const e = new Error('That fix isn’t available.'); e.status = 400; throw e
  }
  const p = await fub(key, 'GET', `people/${personId}?fields=id,stage,assignedUserId`)
  if (!mineOk && String(p.assignedUserId) !== String(profile.fub_user_id) && profile.account_type !== 'admin') {
    const e = new Error('That contact isn’t assigned to you in Follow Up Boss.'); e.status = 403; throw e
  }
  const cur = String(p.stage || '').toLowerCase()
  if (ORDER.indexOf(cur) >= ORDER.indexOf(stage.toLowerCase())) return { saved: true, already: true } // never backward
  await fub(key, 'PUT', `people/${personId}`, { stage })
  return { saved: true }
}
