// api/_wtd/board.js
// Everything the Command Center shows: scoreboard, chains, this week, prompt cards.
import { sb, fub, addDays, weekStart, dow } from './core.js'
import { phaseOf, focusBoard, FOCUS } from './phase.js'

const WEEKS_BACK = 10

export async function standardFor(division, today) {
  const rows = await sb(`standards?scope=eq.division&division=eq.${division || 'collective'}&effective_date=lte.${today}&order=effective_date.desc&limit=1&select=*`)
  return (rows && rows[0]) || { nurtures_per_week: 15, taken_per_month_phase1: 1, rates: {} }
}

export async function planFor(userId, year) {
  const rows = await sb(`mb_plan_goals?user_id=eq.${userId}&plan_year=eq.${year}&select=summary,committed_at`)
  const g = rows && rows[0]
  return g && g.committed_at && g.summary ? g.summary : null
}

// Nurture rows for one agent, from WEEKS_BACK weeks before `start` onward.
export async function nurtureRows(agentId, start) {
  const from = addDays(start, -7 * WEEKS_BACK)
  return await sb(`nurtures?agent_id=eq.${agentId}&week_bucket_start=gte.${from}&select=nurture_date,week_bucket_start,person_name,logged_at&order=logged_at.asc`) || []
}

// Per week: logged, carried in, total, and how full the bucket was by the end of each weekday.
export function weekBook(rows, perWeek, firstStart, lastStart) {
  const book = {}
  let carry = 0
  for (let w = firstStart; w <= lastStart; w = addDays(w, 7)) {
    const mine = rows.filter(r => r.week_bucket_start === w)
    const days = [0, 1, 2, 3, 4].map(d => {
      const date = addDays(w, 2 + d)
      return { date, filled: carry + mine.filter(r => r.nurture_date <= date).length }
    })
    const total = carry + mine.length
    book[w] = { start: w, logged: mine.length, carriedIn: carry, total, days, names: mine.map(r => r.person_name) }
    carry = Math.max(0, total - perWeek)
  }
  return book
}

// Daily chain for one weekly target. A day holds when the bucket is at least
// (target / 5) x weekdays elapsed by the end of it. Front-loading keeps it alive.
export function chain(book, start, today, perWeek) {
  const perDay = perWeek / 5
  const thisWeek = book[start]
  const links = thisWeek.days.map((d, i) => {
    const need = Math.ceil(perDay * (i + 1))
    if (d.date < today) return d.filled >= need ? 'held' : 'broke'
    if (d.date === today) return d.filled >= need ? 'held' : 'today'
    return 'todo'
  })
  // Streak: held weekdays in a row, counting back from today (or yesterday if today isn't held yet).
  let streak = 0
  const weeks = Object.keys(book).sort().reverse()
  outer: for (const w of weeks) {
    const days = book[w].days.slice().reverse()
    for (let i = 0; i < days.length; i++) {
      const d = days[i], idx = 4 - i
      if (d.date > today) continue
      const held = d.filled >= Math.ceil(perDay * (idx + 1))
      if (d.date === today && !held) continue
      if (!held) break outer
      streak++
    }
  }
  return { perWeek, links, streak, left: Math.max(0, perWeek - thisWeek.total) }
}

export async function scoreboard(fubUserId, today, std, plan, phase = 1) {
  const m0 = today.slice(0, 7) + '-01'
  const deals = await sb(`leaderboard_deals?owner_fub_user_id=eq.${fubUserId}&or=(signed_date.gte.${m0},under_contract_date.gte.${m0})&select=signed_date,under_contract_date`) || []
  const taken = deals.filter(d => d.signed_date && d.signed_date >= m0 && d.signed_date <= today).length
  const uc = deals.filter(d => d.under_contract_date && d.under_contract_date >= m0 && d.under_contract_date <= today).length
  const t = (plan && plan.targets) || {}
  // Phase 2 raises the clients-taken floor (standards.taken_floor_phase2).
  const floor = phase === 2 ? (std.taken_floor_phase2 || 3) : (std.taken_per_month_phase1 || 1)
  const takenTarget = Math.max(floor, Math.ceil(Number(t.clients && t.clients.monthly) || 0))
  const ucTarget = Math.max(1, Math.ceil(Number(t.uc && t.uc.monthly) || 0))
  return { taken, takenTarget, uc, ucTarget }
}

export async function promptCards(agentId, teamKey) {
  const rows = await sb(`nurture_prompts?agent_id=eq.${agentId}&status=eq.pending&order=call_at.desc&limit=10&select=id,fub_person_id,person_name,call_at,duration_sec`) || []
  for (const r of rows) {
    if (r.person_name) continue
    try {
      const p = await fub(teamKey, 'GET', `people/${r.fub_person_id}?fields=id,name`)
      if (p && p.name) {
        r.person_name = p.name
        await sb(`nurture_prompts?id=eq.${r.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ person_name: p.name }) })
      }
    } catch (e) { /* name stays blank */ }
  }
  return rows
}

export async function board(profile, today, teamKey) {
  const start = weekStart(today)
  const year = Number(today.slice(0, 4))
  const [std, plan, rows, ph] = await Promise.all([standardFor(profile.division, today), planFor(profile.id, year), nurtureRows(profile.id, start), phaseOf(profile.id, today)])
  const stdWeek = std.nurtures_per_week || 15
  const book = weekBook(rows, stdWeek, addDays(start, -7 * WEEKS_BACK), start)
  const planWeek = plan && plan.targets && plan.targets.nurture ? Math.ceil(Number(plan.targets.nurture.weekly) || 0) : 0
  const goalBook = planWeek ? weekBook(rows, planWeek, addDays(start, -7 * WEEKS_BACK), start) : null
  const [score, prompts, focusC] = await Promise.all([
    scoreboard(profile.fub_user_id, today, std, plan, ph.phase), promptCards(profile.id, teamKey),
    ph.focus !== 'nurture' ? focusBoard(profile, ph.focus, std, plan, today) : null,
  ])
  return {
    weekday: dow(today),
    week: { start, total: book[start].total, carriedIn: book[start].carriedIn, logged: book[start].logged },
    // Both chains follow the agent's focus: nurtures in Phase 1, the leader's pick in Phase 2.
    phase: ph.phase,
    focus: { key: ph.focus, label: FOCUS[ph.focus].label, unit: focusC ? focusC.unit : 'day', pending: ph.pending ? { label: FOCUS[ph.pending.focus].label, from: ph.pending.from } : null },
    focusList: focusC ? focusC.list : null,
    chains: focusC ? focusC.chains : {
      standard: chain(book, start, today, stdWeek),
      goal: goalBook ? chain(goalBook, start, today, planWeek) : null,
    },
    score,
    prompts,
  }
}
