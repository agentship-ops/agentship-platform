// api/_wtd/oneonone.js
// 1:1s: prep, what's filled in for the agent, the leader's diagnosis, and how 1:1s feed the commitment record.
// The leader picks each date. Prep is due 8:00 PM Eastern the night before.
import { sb, addDays } from './core.js'
import { planFor } from './board.js'

export const PREP_HOUR = 20 // 8:00 PM Eastern, the night before

// Now in Eastern time as "YYYY-MM-DDTHH:MM", so it compares directly with a deadline string.
export function easternNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}
export const prepDue = date => `${addDays(date, -1)}T${String(PREP_HOUR).padStart(2, '0')}:00`

// What a 1:1 really is right now: a scheduled one whose prep deadline passed with nothing
// submitted counts as cancelled, not prepared, even before anyone touches it.
export function stateOf(o, now) {
  if (o.status === 'held') return 'held'
  if (o.status === 'cancelled') return o.cancel_reason === 'not_prepared' ? 'not_prepared' : 'cancelled'
  if (!o.submitted_at && now >= prepDue(o.meeting_date)) return 'not_prepared'
  return o.submitted_at ? 'ready' : 'not_yet'
}
export const STATE_LABEL = { held: 'Held', cancelled: 'Called off', not_prepared: 'Cancelled · not prepared', ready: 'Ready', not_yet: 'Prep not in yet' }

// 1:1 items for the commitment record, in the same shape WIG uses: { due, state, kind, text }.
// Prep counts once its deadline passes (done if submitted, missed if not).
// An action counts at the next 1:1 (open until then; unmarked after it counts as missed).
export function oneOnOneItems(rows, now) {
  const today = now.slice(0, 10)
  const list = rows.slice().sort((a, b) => a.meeting_date.localeCompare(b.meeting_date))
  const out = []
  list.forEach((o, i) => {
    const st = stateOf(o, now)
    if (now >= prepDue(o.meeting_date) && st !== 'cancelled') {
      // A missed prep the leader marked "for cause" stays on the record but doesn't count.
      out.push({ kind: '1:1 prep', id: o.id, meeting_date: o.meeting_date, due: o.meeting_date, state: st === 'not_prepared' ? (o.prep_cause ? 'cause' : 'missed') : 'done', text: 'Prep submitted by 8 PM the night before', reason: o.prep_cause_reason || '' })
    }
    if (o.status === 'held' && o.action) {
      const next = list.slice(i + 1).find(x => stateOf(x, now) !== 'cancelled')
      const due = next ? next.meeting_date : null
      const state = o.action_result || (due && today > due ? 'unmarked' : 'open')
      out.push({ kind: '1:1 action', id: o.id, meeting_date: o.meeting_date, due: due || '9999-12-31', state, text: o.action, oneOnOneId: o.id, reason: o.action_cause_reason || '' })
    }
  })
  return out
}

// ---------- What the prep fills in for the agent ----------

const sideOf = s => (s ? (/sell|list/i.test(s) ? 'Seller' : 'Buyer') : '')
const dealView = d => ({ dealId: d.fub_deal_id, name: d.client_name || 'Client', side: sideOf(d.side), source: d.lead_source || '' })

// Financial goals, clients taken and under contract this month, and the deals the agent can pick from.
export async function prepFacts(agent, today) {
  const year = Number(today.slice(0, 4))
  const y0 = `${year}-01-01`, m0 = today.slice(0, 7) + '-01'
  const [thisPlan, nextPlan, deals] = await Promise.all([
    planFor(agent.id, year),
    today.slice(5, 7) === '12' ? planFor(agent.id, year + 1) : null,
    agent.fub_user_id ? sb(`leaderboard_deals?owner_fub_user_id=eq.${agent.fub_user_id}&select=fub_deal_id,client_name,side,lead_source,appt_met_date,signed_date,under_contract_date,closed_date,agent_gci`) : [],
  ])
  const all = deals || []
  // In December, a locked plan for next year shows in #2 if this year has none (Dec 18, 2026).
  // Its year hasn't started, so nothing is closed toward it yet and it can't be behind.
  const ahead = !thisPlan && !!nextPlan
  const plan = thisPlan || nextPlan
  const closed = ahead ? [] : all.filter(d => d.closed_date && d.closed_date >= y0 && d.closed_date <= today)
  const actualGci = Math.round(closed.reduce((s, d) => s + (Number(d.agent_gci) || 0), 0))
  const goalGci = plan ? Math.round(Number(plan.gci) || 0) : null
  const goalTx = plan ? Math.round(Number(plan.tx) || 0) : null
  const dayFrac = (Math.round((new Date(today + 'T12:00:00Z') - new Date(y0 + 'T12:00:00Z')) / 86400000) + 1) / (year % 4 === 0 ? 366 : 365)
  const expected = goalTx ? goalTx * dayFrac : 0
  const behindBy = ahead ? 0 : goalTx ? Math.max(0, Math.ceil(expected - closed.length)) : null
  const takenThisMonth = all.filter(d => d.signed_date && d.signed_date >= m0 && d.signed_date <= today)
  const ucThisMonth = all.filter(d => d.under_contract_date && d.under_contract_date >= m0 && d.under_contract_date <= today)
  const yearAgo = addDays(today, -365)
  return {
    financial: {
      hasPlan: !!plan, planYear: ahead ? year + 1 : year, startsSoon: ahead, goalGci, goalTx, actualGci, actualTx: closed.length,
      needGci: goalGci != null ? Math.max(0, goalGci - actualGci) : null,
      needTx: goalTx != null ? Math.max(0, goalTx - closed.length) : null,
      onPace: goalTx ? behindBy === 0 : null, behindBy,
    },
    // So the screen can say why A to D are empty: not linked to Follow Up Boss, or no deals there yet.
    fub: !agent.fub_user_id ? 'none' : all.length ? 'ok' : 'empty',
    taken: takenThisMonth.map(dealView),
    uc: ucThisMonth.map(dealView),
    sourceMix: mix(takenThisMonth),
    // C: appointments gone on (last 12 months) that haven't signed. D: signed clients not yet under contract.
    nextOptions: all.filter(d => d.appt_met_date && d.appt_met_date >= yearAgo && !d.signed_date && !d.closed_date)
      .sort((a, b) => b.appt_met_date.localeCompare(a.appt_met_date)).slice(0, 60).map(dealView),
    ucOptions: all.filter(d => d.signed_date && !d.under_contract_date && !d.closed_date)
      .sort((a, b) => b.signed_date.localeCompare(a.signed_date)).slice(0, 60).map(dealView),
  }
}

function mix(deals) {
  if (!deals.length) return ''
  const c = {}
  deals.forEach(d => { const k = d.lead_source || 'Unknown'; c[k] = (c[k] || 0) + 1 })
  const [top, n] = Object.entries(c).sort((a, b) => b[1] - a[1])[0]
  return `${n} of ${deals.length} from ${top}`
}

// For the leader: have the picked clients moved since the prep?
export async function picksNow(agent, picks, since) {
  const ids = (picks || []).map(p => p.dealId).filter(Boolean)
  if (!ids.length || !agent.fub_user_id) return picks || []
  const rows = await sb(`leaderboard_deals?fub_deal_id=in.(${ids.join(',')})&owner_fub_user_id=eq.${agent.fub_user_id}&select=fub_deal_id,signed_date,under_contract_date,closed_date`) || []
  const day = (since || '').slice(0, 10)
  return picks.map(p => {
    const d = rows.find(r => String(r.fub_deal_id) === String(p.dealId))
    let moved = ''
    if (d) {
      if (p.kind === 'next' && d.signed_date && d.signed_date >= day) moved = 'Signed ' + d.signed_date
      if (p.kind === 'uc30' && d.under_contract_date && d.under_contract_date >= day) moved = 'Under contract ' + d.under_contract_date
      if (d.closed_date && d.closed_date >= day) moved = 'Closed ' + d.closed_date
    }
    return { ...p, moved }
  })
}

// ---------- Diagnosis: where the funnel breaks worst, last 12 months ----------

const STAGES = [
  ['nurture', 'set', 'Nurture → Appt set', 'Coach asking for the appointment.'],
  ['set', 'met', 'Set → Gone on', 'Coach confirming appointments so they show.'],
  ['met', 'clients', 'Gone on → Taken', 'Coach the consultation close, not lead gen.'],
  ['clients', 'uc', 'Taken → Under contract', 'Coach writing and winning offers.'],
  ['uc', 'closed', 'Under contract → Closed', 'Look at what is falling apart before closing.'],
]

export async function diagnosis(agent, today, stdRates) {
  const from = addDays(today, -365)
  const [nurt, deals] = await Promise.all([
    sb(`nurtures?agent_id=eq.${agent.id}&nurture_date=gte.${from}&select=id`),
    agent.fub_user_id ? sb(`leaderboard_deals?owner_fub_user_id=eq.${agent.fub_user_id}&select=appt_set_date,appt_met_date,signed_date,under_contract_date,closed_date`) : [],
  ])
  const inWin = f => (deals || []).filter(d => d[f] && d[f] >= from && d[f] <= today).length
  const n = { nurture: (nurt || []).length, set: inWin('appt_set_date'), met: inWin('appt_met_date'), clients: inWin('signed_date'), uc: inWin('under_contract_date'), closed: inWin('closed_date') }
  const rates = stdRates || {}
  let worst = null
  const stages = STAGES.map(([from_, to, label, coach]) => {
    const std = Number(rates[from_]) || null
    const you = n[from_] >= 3 ? Math.min(100, Math.round((n[to] / n[from_]) * 100)) : null // too few to judge below 3
    const gap = you != null && std != null ? std - you : null
    const row = { label, you, std, gap, coach, counts: [n[from_], n[to]] }
    if (gap != null && gap > 0 && (!worst || gap > worst.gap)) worst = row
    return row
  })
  return { stages, worst: worst ? { label: worst.label, coach: worst.coach } : null, counts: n }
}

// ---------- My Wins: every win from 1:1 prep and WIG this year ----------

export async function winsFor(agentId, year) {
  const y0 = `${year}-01-01`, y1 = `${year}-12-31`
  const [oo, wig] = await Promise.all([
    sb(`one_on_ones?agent_id=eq.${agentId}&meeting_date=gte.${y0}&meeting_date=lte.${y1}&submitted_at=not.is.null&select=meeting_date,prep`),
    sb(`wig_commitments?agent_id=eq.${agentId}&meeting_date=gte.${y0}&meeting_date=lte.${y1}&win=not.is.null&select=meeting_date,win`),
  ])
  const out = []
  for (const o of oo || []) {
    const p = o.prep || {}
    if (p.winPersonal) out.push({ date: o.meeting_date, kind: '1:1 · personal', text: p.winPersonal })
    if (p.winPro) out.push({ date: o.meeting_date, kind: '1:1 · professional', text: p.winPro })
    if (p.grateful) out.push({ date: o.meeting_date, kind: '1:1 · grateful for', text: p.grateful })
  }
  for (const w of wig || []) out.push({ date: w.meeting_date, kind: 'WIG', text: w.win })
  return out.sort((a, b) => b.date.localeCompare(a.date))
}
