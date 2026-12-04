// api/_wtd/sheet.js
// The monthly Win the Day sheet, and the freeze that saves it on the 1st.
import { sb, addDays, weekStart } from './core.js'
import { standardFor, nurtureRows, weekBook } from './board.js'

// Weeks (Saturday through Friday) that belong to the month: a week goes to the month
// most of its weekdays fall in, which is the month its Wednesday is in.
function monthWeeks(month) {
  const first = month + '-01'
  let w = addDays(weekStart(first), -7)
  while (addDays(w, 4).slice(0, 7) < month) w = addDays(w, 7)
  const out = []
  for (; addDays(w, 4).slice(0, 7) === month; w = addDays(w, 7)) out.push(w)
  return out
}

const sideOf = s => (s ? (/sell|list/i.test(s) ? 'Seller' : 'Buyer') : '')

export async function buildSheet(profile, month, today) {
  const weeks = monthWeeks(month)
  const std = await standardFor(profile.division, today)
  const perWeek = std.nurtures_per_week || 15
  const last = weeks[weeks.length - 1]
  const rows = await nurtureRows(profile.id, last)
  const book = weekBook(rows, perWeek, addDays(weeks[0], -70), last)

  const m0 = month + '-01', m1 = addDays(addDays(m0, 32).slice(0, 7) + '-01', -1)
  const wStart = weeks[0], wEnd = addDays(last, 6)
  const deals = profile.fub_user_id ? (await sb(`leaderboard_deals?owner_fub_user_id=eq.${profile.fub_user_id}&or=(appt_set_date.gte.${wStart},signed_date.gte.${m0},under_contract_date.gte.${m0},closed_date.gte.${m0})&select=client_name,side,lead_source,appt_set_date,appt_met_date,signed_date,under_contract_date,closed_date`) || []) : []
  const person = d => ({ name: d.client_name || 'Client', side: sideOf(d.side), source: d.lead_source || '' })
  const inMonth = (d, f) => d[f] && d[f] >= m0 && d[f] <= m1

  const weekRows = weeks.map(w => {
    const b = book[w]
    const boxes = []
    for (let i = 0; i < Math.min(b.carriedIn, perWeek); i++) boxes.push({ name: 'Carried forward', carried: true })
    b.names.forEach(n => { if (boxes.length < perWeek) boxes.push({ name: n || 'Nurture' }) })
    const end = addDays(w, 6)
    const appts = deals.filter(d => d.appt_set_date && d.appt_set_date >= w && d.appt_set_date <= end)
      .sort((a, c) => a.appt_set_date.localeCompare(c.appt_set_date))
      .map(d => ({ ...person(d), met: !!d.appt_met_date }))
    return {
      start: w, end, logged: b.logged, carriedIn: b.carriedIn, total: b.total,
      carriedOut: Math.max(0, b.total - perWeek), boxes, appts,
    }
  })

  return {
    month, perWeek,
    required: perWeek * weeks.length,
    logged: weekRows.reduce((s, w) => s + w.logged, 0),
    counted: weekRows.reduce((s, w) => s + Math.min(perWeek, w.total), 0),
    carriedOut: weekRows.length ? weekRows[weekRows.length - 1].carriedOut : 0,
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
