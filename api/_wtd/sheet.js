// api/_wtd/sheet.js
// The monthly Win the Day sheet, and the freeze that saves it on the 1st.
import { sb, addDays } from './core.js'
import { standardFor, nurtureRows } from './board.js'

// Every month is four weeks (Melissa, Dec 16, 2026). Dates don't matter: days 1 to 7 are
// Week 1, 8 to 14 Week 2, 15 to 21 Week 3, and 22 to the end of the month Week 4, so the
// goal is 4 x the weekly standard (60) every month and vacations work themselves out.
// A week's extra nurtures carry into the next week. The month counts every nurture up to the
// goal, whichever week it landed in, and anything past the goal carries into Week 1 of the next
// month (Melissa, Dec 17, 2026). Carrying starts with January 2027; December 2026 was practice.
const WEEKS = 4
const weekOf = date => Math.min(WEEKS - 1, Math.floor((Number(date.slice(8, 10)) - 1) / 7))

const CARRY_FROM = '2027-01' // first month whose extras roll forward
const nextMonth = m => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}` }

// Nurtures carried into this month: every month since CARRY_FROM adds what it logged plus what
// it was handed, and passes on anything past the goal.
async function carriedIn(agentId, month, goal) {
  if (month <= CARRY_FROM) return 0
  const rows = await sb(`nurtures?agent_id=eq.${agentId}&nurture_date=gte.${CARRY_FROM}-01&nurture_date=lt.${month}-01&select=nurture_date`) || []
  const per = {}
  rows.forEach(r => { const k = r.nurture_date.slice(0, 7); per[k] = (per[k] || 0) + 1 })
  let carry = 0
  for (let m = CARRY_FROM; m < month; m = nextMonth(m)) carry = Math.max(0, (per[m] || 0) + carry - goal)
  return carry
}

const sideOf = s => (s ? (/sell|list/i.test(s) ? 'Seller' : 'Buyer') : '')

export async function buildSheet(profile, month, today) {
  const std = await standardFor(profile.division, today)
  const perWeek = std.nurtures_per_week || 15
  const m0 = month + '-01', m1 = addDays(addDays(m0, 32).slice(0, 7) + '-01', -1)
  const rows = (await nurtureRows(profile.id, m0)).filter(r => r.nurture_date >= m0 && r.nurture_date <= m1)

  const deals = profile.fub_user_id ? (await sb(`leaderboard_deals?owner_fub_user_id=eq.${profile.fub_user_id}&or=(appt_set_date.gte.${m0},signed_date.gte.${m0},under_contract_date.gte.${m0},closed_date.gte.${m0})&select=client_name,side,lead_source,appt_set_date,appt_met_date,signed_date,under_contract_date,closed_date`)) || [] : []
  const person = d => ({ name: d.client_name || 'Client', side: sideOf(d.side), source: d.lead_source || '' })
  const inMonth = (d, f) => d[f] && d[f] >= m0 && d[f] <= m1

  const fromLastMonth = await carriedIn(profile.id, month, perWeek * WEEKS)
  let carry = fromLastMonth
  const weekRows = Array.from({ length: WEEKS }, (_, i) => {
    const start = addDays(m0, i * 7), end = i === WEEKS - 1 ? m1 : addDays(m0, i * 7 + 6)
    const mine = rows.filter(r => weekOf(r.nurture_date) === i)
    const carriedIn = carry, total = carriedIn + mine.length
    const boxes = []
    for (let k = 0; k < Math.min(carriedIn, perWeek); k++) boxes.push({ name: 'Carried forward', carried: true })
    mine.forEach(r => { if (boxes.length < perWeek) boxes.push({ name: r.person_name || 'Nurture' }) })
    carry = Math.max(0, total - perWeek)
    const appts = deals.filter(d => inMonth(d, 'appt_set_date') && weekOf(d.appt_set_date) === i)
      .sort((a, c) => a.appt_set_date.localeCompare(c.appt_set_date))
      .map(d => ({ ...person(d), met: !!d.appt_met_date }))
    return { week: i + 1, start, end, logged: mine.length, carriedIn, total, carriedOut: carry, boxes, appts }
  })

  return {
    month, perWeek, weeksPerMonth: WEEKS,
    required: perWeek * WEEKS,
    logged: rows.length,
    carriedIn: fromLastMonth,
    // The month counts every nurture up to the goal, whichever week it landed in, plus any
    // carried in from last month. Anything past the goal carries into next month.
    counted: Math.min(perWeek * WEEKS, rows.length + fromLastMonth),
    carriedOut: Math.max(0, rows.length + fromLastMonth - perWeek * WEEKS),
    weeks: weekRows,
    taken: deals.filter(d => inMonth(d, 'signed_date')).map(d => ({ ...person(d), date: d.signed_date })),
    uc: deals.filter(d => inMonth(d, 'under_contract_date')).map(d => ({ ...person(d), date: d.under_contract_date })),
    closed: deals.filter(d => inMonth(d, 'closed_date')).map(d => ({ ...person(d), date: d.closed_date })),
  }
}

// Saved months, newest first, for the dropdown.
export async function savedMonths(agentId) {
  const rows = await sb(`monthly_sheets?agent_id=eq.${agentId}&select=month&order=month.desc`) || []
  return rows.map(r => r.month.slice(0, 7))
}

export async function frozenSheet(agentId, month) {
  const rows = await sb(`monthly_sheets?agent_id=eq.${agentId}&month=eq.${month}-01&select=snapshot,frozen_at`)
  return rows && rows[0] ? { ...rows[0].snapshot, frozenAt: rows[0].frozen_at } : null
}

// Runs on the 1st: save last month for every agent. Never overwrites a saved month.
export async function freezeLastMonth(today) {
  const month = addDays(today.slice(0, 7) + '-01', -1).slice(0, 7)
  const people = await sb('profiles?fub_user_id=not.is.null&select=id,first_name,last_name,fub_user_id,division') || []
  let saved = 0
  for (const p of people) {
    const snapshot = await buildSheet(p, month, today)
    await sb('monthly_sheets?on_conflict=agent_id,month', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ agent_id: p.id, month: month + '-01', snapshot }),
    })
    saved++
  }
  return { month, saved }
}
