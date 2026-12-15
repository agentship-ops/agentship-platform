// api/_wtd/phase.js
// Phases (Kalie's spec). Every agent starts in Phase 1: the focus is nurtures.
// A leader unlocks Phase 2 and picks the focus: appointments set, appointments gone on,
// or clients taken. Unlocking takes effect right away. After that, a focus change (or going
// back to Phase 1) takes effect on the 1st of next month, so a month is measured against one
// target and a streak isn't cut short mid-month (Melissa, Dec 8, 2026).
// Leaders are prompted to unlock at 250 nurtures from outside the agent's initial list,
// then again every 50 after that if they choose "Not yet".
import { sb, addDays, weekStart, planMonth } from './core.js'

export const FIRST_PROMPT = 250
export const PROMPT_EVERY = 50
export const FOCUS = {
  nurture: { label: 'Nurtures' },
  set: { label: 'Appointments set', field: 'appt_set_date', next: 'appt_met_date', nextLabel: 'Met', std: 'appts_set_per_week', plan: 'set', list: 'This week’s appointments' },
  met: { label: 'Appointments gone on', field: 'appt_met_date', next: 'signed_date', nextLabel: 'Signed', std: 'appts_held_per_week', plan: 'met', list: 'This week’s appointments gone on' },
  clients: { label: 'Clients taken', field: 'signed_date', next: 'under_contract_date', nextLabel: 'Under contract', std: 'taken_floor_phase2', plan: 'clients', monthly: true, list: 'This month’s clients taken' },
}
export const firstOfNextMonth = today => {
  const [y, m] = today.split('-').map(Number)
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
}

// The phase in effect today, plus any change waiting for the 1st.
export async function phaseOf(agentId, today) {
  const [p] = await sb(`agent_phases?agent_id=eq.${agentId}&select=*`) || []
  if (!p) return { phase: 1, focus: 'nurture', promptAt: FIRST_PROMPT, unlockedAt: null, pending: null }
  let phase = p.phase, focus = p.phase === 2 ? p.focus : 'nurture', pending = null
  if (p.pending_from) {
    if (today && p.pending_from <= today) { phase = p.pending_phase; focus = p.pending_phase === 2 ? p.pending_focus : 'nurture' }
    else pending = { phase: p.pending_phase, focus: p.pending_phase === 2 ? p.pending_focus : 'nurture', from: p.pending_from }
  }
  return { phase, focus, promptAt: p.prompt_at || FIRST_PROMPT, unlockedAt: p.unlocked_at, pending }
}

// MOTIF nurtures from people who aren't on the agent's initial list. Nurtures saved before
// Dec 2026 don't know (on_initial_list is empty) and count as outside.
export async function outsideCount(agentId) {
  const rows = await sb(`nurtures?agent_id=eq.${agentId}&or=(on_initial_list.is.null,on_initial_list.eq.false)&select=id`) || []
  return rows.length
}

export async function phaseInfo(agentId, today) {
  const [ph, outside] = await Promise.all([phaseOf(agentId, today), outsideCount(agentId)])
  return { ...ph, outside, promptDue: ph.phase === 1 && !ph.pending && outside >= ph.promptAt }
}

// Target for a Phase 2 focus: the standard, or the plan if higher. Weekly for appointments,
// monthly for clients taken (this month's own plan goal, see planMonth).
export function focusTarget(focus, std, plan, today) {
  const f = FOCUS[focus]
  const t = (plan && plan.targets && plan.targets[f.plan]) || {}
  const s = Number(std[f.std]) || (f.monthly ? 3 : 1)
  const p = f.monthly ? planMonth(plan, f.plan, today) : Math.ceil(Number(t.weekly) || 0)
  return { std: s, goal: Math.max(s, p) }
}

const monthStart = iso => iso.slice(0, 7) + '-01'
const addMonths = (iso, n) => { const [y, m] = iso.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 10) }
const short = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const monthName = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })

// Phase 2 chains are weekly (monthly for clients taken): each link is one week, won when the
// target is hit by Friday. Shows the last 5 finished weeks plus this one.
function periodChain(deals, field, target, periods, today) {
  const links = periods.map((p, i) => {
    const count = deals.filter(d => d[field] && d[field] >= p.from && d[field] <= p.to && d[field] <= today).length
    const current = i === periods.length - 1
    return { label: p.label, count, won: count >= target, current, state: count >= target ? 'held' : current ? 'today' : 'broke' }
  })
  let streak = 0
  for (let i = links.length - 1; i >= 0; i--) {
    if (links[i].current && !links[i].won) continue
    if (!links[i].won) break
    streak++
  }
  const now = links[links.length - 1]
  return { perWeek: target, links, streak, left: Math.max(0, target - now.count) }
}

// Chains and "this week's" list for a Phase 2 focus, from Follow Up Boss deals.
export async function focusBoard(profile, focus, std, plan, today) {
  const f = FOCUS[focus]
  const periods = []
  if (f.monthly) {
    const m0 = monthStart(today)
    for (let i = 5; i >= 0; i--) { const from = addMonths(m0, -i); periods.push({ from, to: addDays(addMonths(from, 1), -1), label: i === 0 ? 'Now' : monthName(from) }) }
  } else {
    const w0 = weekStart(today)
    for (let i = 5; i >= 0; i--) { const from = addDays(w0, -7 * i); periods.push({ from, to: addDays(from, 6), label: i === 0 ? 'Now' : short(addDays(from, 2)) }) }
  }
  const deals = profile.fub_user_id
    ? await sb(`leaderboard_deals?owner_fub_user_id=eq.${profile.fub_user_id}&${f.field}=gte.${periods[0].from}&select=${f.field},${f.next},client_name,side`) || []
    : []
  const t = focusTarget(focus, std, plan, today)
  const now = periods[periods.length - 1]
  const sideOf = s => (s ? (/sell|list/i.test(s) ? 'Seller' : 'Buyer') : '')
  const items = deals.filter(d => d[f.field] >= now.from && d[f.field] <= today)
    .sort((a, b) => a[f.field].localeCompare(b[f.field]))
    .map(d => ({ name: d.client_name || 'Client', side: sideOf(d.side), done: !!d[f.next], status: d[f.next] ? f.nextLabel : short(d[f.field]) }))
  return {
    unit: f.monthly ? 'month' : 'week',
    chains: {
      standard: periodChain(deals, f.field, t.std, periods, today),
      goal: t.goal > t.std ? periodChain(deals, f.field, t.goal, periods, today) : null,
    },
    list: { title: f.list, target: t.goal, items },
  }
}
