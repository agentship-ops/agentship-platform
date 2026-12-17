// api/_wtd/signals.js
// "Who to call today" on the Command Center (Kalie's Main mockup, Melissa's rules, Dec 10, 2026).
//
// Up to 5 high-intent people assigned to the agent who did something in Follow Up Boss in the
// last 24 hours and are NOT already on today's lists:
//   - skipped: anyone on the agent's "Follow Up | Clear Daily" or "Chaos Control | Clear Daily"
//     smart lists (pond lists are not skipped), anyone the agent called today, anyone already
//     handled from this card today, and anyone in Trash or Closed.
//   - ranked: asked a question (inquiry) > new lead nobody has called > saved homes >
//     viewed 3+ homes > other website activity. Back in market (first activity in 6+ months) adds weight.
// Uses the agent's own FUB key, so smart lists and "assigned to me" read as the agent sees them.
// No phone numbers or emails ever leave this file.

import { fub, sb, addDays } from './core.js'
import { dueFromNote, quote } from './notedue.js'

export const MAX = 5
const NOTE_LOOKBACK_DAYS = 180 // how far back to read the agent's call notes
const NOTE_WINDOW_DAYS = 7     // a note stays on the card for a week after it comes due
const MISSED_LOOKBACK_DAYS = 4 // compare today's lists with the last saved day within this many days
const EVENT_TYPES = ['Inquiry', 'Property Inquiry', 'Seller Inquiry', 'General Inquiry', 'Saved Property', 'Viewed Property', 'Registration', 'Viewed Page', 'Saved Search']
const NEW_LEAD_DAYS = 3
const QUIET_DAYS = 180
const DEAD_STAGES = new Set(['trash', 'closed'])

const hoursAgo = iso => (Date.now() - new Date(iso).getTime()) / 36e5
export function ago(iso) {
  const h = hoursAgo(iso)
  if (h < 1) return 'just now'
  if (h < 24) return Math.round(h) === 1 ? '1 hour ago' : `${Math.round(h)} hours ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const money = n => (n ? '$' + (n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : Math.round(n / 1000) + 'K') : '')

// Everyone on today's "Follow Up | Clear Daily" and "Chaos Control | Clear Daily" lists.
// FUB's API gives no folder names and repeats list names across folders, so the lists are
// named here by their FUB number, matched to Melissa's screenshot of the two folders (Dec 10, 2026).
// Pond lists are left out on purpose.
export const CLEAR_DAILY = {
  196: 'Hand Raisers', 197: 'Recently Active', 198: 'New Leads', 199: 'Watch Leads',
  200: 'Weekly Nurtures', 201: 'Bi-Weekly Nurtures', 202: 'Monthly Nurtures', 203: 'Quarterly Nurtures',
  239: 'Winston Handoffs', 240: 'Winston Handoffs', // two lists share this name; the log below shows which one holds people
  180: 'Current Clients', 213: 'At Risk', 181: 'Nurtures W/O Timeframe', 126: 'Missing DTD2 Tags',
}
async function onTodaysLists(key, audit) {
  const out = new Set()
  const counts = []
  let problem = null
  for (const id of Object.keys(CLEAR_DAILY)) {
    let total = null
    for (let offset = 0; offset < 3000; offset += 100) {
      const p = await fub(key, 'GET', `people?smartListId=${id}&limit=100&offset=${offset}&fields=id`).catch(e => { problem = e.message; return null })
      if (!p) break
      if (total === null) total = p._metadata && p._metadata.total
      const rows = p.people || []
      rows.forEach(x => out.add(String(x.id)))
      if (rows.length < 100) break
    }
    counts.push(`${id} ${CLEAR_DAILY[id]}: ${total === null ? 'not visible' : total}`)
  }
  console.log('signals Clear Daily lists:', counts.join(' | '), problem ? '| last problem: ' + problem : '')
  // One-time check for an admin: the size of every smart list, to match the two folders by their counts.
  if (audit) {
    const r = await fub(key, 'GET', 'smartLists?all=true&limit=100').catch(() => null)
    const all = (r && r.smartlists) || []
    const sizes = []
    for (const l of all) {
      const p = await fub(key, 'GET', `people?smartListId=${l.id}&limit=1&fields=id`).catch(e => ({ err: e.message }))
      sizes.push(`${l.id}=${l.name}: ${p && p._metadata ? p._metadata.total : p && p.err ? 'error' : '?'}`)
    }
    for (let i = 0; i < sizes.length; i += 25) console.log('signals list sizes', i + 1, '-', Math.min(i + 25, sizes.length), ':', sizes.slice(i, i + 25).join(' | '))
  }
  return { ids: out, lists: counts }
}

// Recent website activity and inquiries visible to the agent, newest first.
async function recentEvents(key, since) {
  const out = []
  let path = `events?type=${encodeURIComponent(EVENT_TYPES.join(','))}&limit=100`
  for (let page = 0; page < 4 && path; page++) {
    const r = await fub(key, 'GET', path).catch(() => null)
    const rows = (r && r.events) || []
    rows.forEach(e => { if (e.created && e.created >= since && e.personId) out.push(e) })
    const oldest = rows.reduce((m, e) => (e.created && e.created < m ? e.created : m), '9999')
    if (rows.length < 100 || oldest < since) break
    const next = r && r._metadata && r._metadata.next
    path = next ? `events?type=${encodeURIComponent(EVENT_TYPES.join(','))}&limit=100&next=${encodeURIComponent(next)}` : null
  }
  console.log('signals events in last 24h:', out.length)
  return out
}

// People the agent called today (any length), from FUB's call log.
async function calledToday(teamKey, fubUserId, sinceIso) {
  const ids = new Set()
  const r = await fub(teamKey, 'GET', `calls?limit=100&createdAfter=${encodeURIComponent(sinceIso)}`).catch(() => null)
  ;((r && r.calls) || []).forEach(c => { if (String(c.userId) === String(fubUserId) && c.personId) ids.add(String(c.personId)) })
  return ids
}

// The agent's own calls over the last 6 months (with or without a note), newest first.
async function agentCalls(teamKey, fubUserId, sinceIso) {
  const out = []
  let path = `calls?limit=100&createdAfter=${encodeURIComponent(sinceIso)}`
  for (let page = 0; page < 15 && path; page++) {
    const r = await fub(teamKey, 'GET', path).catch(() => null)
    const rows = (r && r.calls) || []
    rows.forEach(c => { if (String(c.userId) === String(fubUserId) && c.personId) out.push(c) })
    const next = r && r._metadata && r._metadata.next
    path = rows.length === 100 && next ? `calls?limit=100&createdAfter=${encodeURIComponent(sinceIso)}&next=${encodeURIComponent(next)}` : null
  }
  return out
}

// "Your note says it's time": the newest call note per person whose timing came due in the
// last week, with no call to them since that note.
function notesDue(calls, today) {
  const latest = new Map() // personId -> newest call
  calls.forEach(c => { const k = String(c.personId); if (!latest.has(k) || latest.get(k).created < c.created) latest.set(k, c) })
  const out = []
  for (const [k, c] of latest) {
    if (!c.note || !String(c.note).trim()) continue
    const due = dueFromNote(c.note, c.created.slice(0, 10))
    if (due && due <= today && due >= addDays(today, -NOTE_WINDOW_DAYS)) out.push({ id: k, note: c.note, noteDate: c.created.slice(0, 10), due })
  }
  return out
}

const shortDay = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const weekday = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' })

// Save today's Clear Daily list, once a day, and return the last saved day before today.
async function listMemory(agentId, today, ids) {
  if (!agentId) return null
  const since = addDays(today, -MISSED_LOOKBACK_DAYS)
  const rows = await sb(`wtd_list_snapshots?agent_id=eq.${agentId}&day=gte.${since}&select=day,person_ids&order=day.desc`).catch(() => null) || []
  if (!rows.some(r => r.day === today)) {
    await sb('wtd_list_snapshots?on_conflict=agent_id,day', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ agent_id: agentId, day: today, person_ids: [...ids].map(Number) }),
    }).catch(e => console.log('signals: could not save today\'s lists:', e.message))
  }
  return rows.find(r => r.day < today) || null
}

function describe(p) {
  if (p.kind === 'note') return `Your note from ${shortDay(p.noteDate)}: “${quote(p.note)}”`
  if (p.kind === 'missed') return `Was on your ${p.list || 'Clear Daily'} list ${p.lastDay === addDays(p.today, -1) ? 'yesterday' : 'on ' + weekday(p.lastDay)} and still hasn’t had a touch.`
  const bits = []
  const ev = p.events
  const inquiry = ev.find(e => /inquiry/i.test(e.type))
  const saves = ev.filter(e => /saved property/i.test(e.type))
  const views = ev.filter(e => /viewed property/i.test(e.type))
  const searches = ev.filter(e => /saved search/i.test(e.type))
  if (inquiry) {
    const where = inquiry.property && (inquiry.property.street || inquiry.property.city)
    bits.push(`Asked about ${where ? where : 'a home'} ${ago(inquiry.created)}.`)
  }
  if (p.newLead) bits.push(`New lead${p.source ? ' from ' + p.source : ''}, came in ${ago(p.created)}. Nobody has called yet.`)
  const homes = [...saves, ...views].filter(e => e.property)
  const prices = homes.map(e => Number(e.property.price) || 0).filter(Boolean)
  const cities = [...new Set(homes.map(e => e.property.city).filter(Boolean))].slice(0, 2)
  const where = cities.length ? ' in ' + cities.join(' and ') : ''
  const under = prices.length ? ' around ' + money(Math.round(prices.reduce((a, b) => a + b, 0) / prices.length)) : ''
  if (saves.length) bits.push(`Saved ${plural(saves.length, 'home')}${where}${under} ${ago(saves[0].created)}.`)
  else if (views.length) bits.push(`Viewed ${plural(views.length, 'home')}${where}${under}, latest ${ago(views[0].created)}.`)
  if (searches.length) bits.push(`Saved a search ${ago(searches[0].created)}.`)
  if (p.backInMarket) bits.push('First activity in over 6 months.')
  if (p.lastCall) bits.push(`Last call ${ago(p.lastCall)}.`)
  else if (!p.newLead) bits.push('No calls logged in Follow Up Boss.')
  return bits.join(' ')
}

function score(p) {
  if (p.kind === 'note') return 250
  if (p.kind === 'missed') return 120
  const ev = p.events
  let s = 0
  if (ev.some(e => /inquiry/i.test(e.type))) s += 400
  if (p.newLead) s += 300
  const saves = ev.filter(e => /saved property|saved search/i.test(e.type)).length
  const views = ev.filter(e => /viewed property/i.test(e.type)).length
  if (saves) s += 200 + 10 * saves
  if (views >= 3) s += 100 + 5 * views
  else s += 10 * views
  if (ev.some(e => /viewed page|registration/i.test(e.type))) s += 20
  if (p.backInMarket) s += 60
  return s
}
function tagOf(p) {
  if (p.kind === 'note') return 'Your note says it’s time'
  if (p.kind === 'missed') return p.lastDay === addDays(p.today, -1) ? 'Missed yesterday' : `Missed ${weekday(p.lastDay)}`
  if (p.events.some(e => /inquiry/i.test(e.type))) return 'Asked a question'
  if (p.newLead) return 'New lead'
  if (p.backInMarket) return 'Back in market'
  return 'Hot'
}

// The card's list for one agent. `handled` = FUB person ids already handled from the card today.
export async function whoToCall({ key, teamKey, fubUserId, agentId, today, handled = new Set(), audit = false }) {
  const since = new Date(Date.now() - 24 * 36e5).toISOString()
  // Midnight Eastern today, as an instant (EST/EDT handled by trying both offsets).
  const startToday = [`${today}T05:00:00Z`, `${today}T04:00:00Z`].find(t => new Date(t) <= new Date()) || `${today}T05:00:00Z`

  const noteSince = new Date(Date.now() - NOTE_LOOKBACK_DAYS * 864e5).toISOString()
  const [lists, events, called, fresh, myCalls] = await Promise.all([
    onTodaysLists(key, audit),
    recentEvents(key, since),
    calledToday(teamKey, fubUserId, startToday),
    fub(key, 'GET', `people?assignedUserId=${fubUserId}&sort=-created&limit=50&fields=id,name,created,stage,source,contacted,assignedUserId`).catch(() => null),
    agentCalls(teamKey, fubUserId, noteSince),
  ])
  const prevDay = await listMemory(agentId, today, lists.ids)

  const people = new Map()
  const add = (id, extra) => {
    const k = String(id)
    if (!people.has(k)) people.set(k, { id: Number(id), events: [] })
    Object.assign(people.get(k), extra)
    return people.get(k)
  }
  const newCut = addDays(today, -NEW_LEAD_DAYS)
  ;((fresh && fresh.people) || []).forEach(p => {
    if (p.created && p.created.slice(0, 10) >= newCut && !Number(p.contacted)) add(p.id, { name: p.name, created: p.created, stage: p.stage, source: p.source, assignedUserId: p.assignedUserId, newLead: true })
  })
  events.forEach(e => add(e.personId, {}).events.push(e))

  // Drop anyone already covered, then fill in who they are and whose they are.
  const skip = id => lists.ids.has(id) || called.has(id) || handled.has(id)
  for (const id of [...people.keys()]) if (skip(id)) people.delete(id)
  // Your note says it's time (not if they're already on today's lists or were called today).
  notesDue(myCalls, today).forEach(n => { if (!skip(n.id) && !people.has(n.id)) add(n.id, { kind: 'note', note: n.note, noteDate: n.noteDate, due: n.due }) })
  // Missed: on the last saved day's Clear Daily lists and still on today's, so nobody got to them.
  if (prevDay) {
    const before = new Set((prevDay.person_ids || []).map(String))
    ;[...lists.ids].filter(id => before.has(id) && !called.has(id) && !handled.has(id) && !people.has(id))
      .slice(0, 15).forEach(id => add(id, { kind: 'missed', lastDay: prevDay.day, today }))
  }
  const unknown = [...people.values()].filter(p => !p.name).map(p => p.id)
  for (let i = 0; i < unknown.length; i += 50) {
    const r = await fub(key, 'GET', `people?id=${unknown.slice(i, i + 50).join(',')}&limit=50&fields=id,name,created,stage,source,assignedUserId`).catch(() => null)
    ;((r && r.people) || []).forEach(p => add(p.id, { name: p.name, created: p.created, stage: p.stage, source: p.source, assignedUserId: p.assignedUserId }))
  }
  let ranked = [...people.values()]
    .filter(p => p.name && String(p.assignedUserId) === String(fubUserId) && !DEAD_STAGES.has(String(p.stage || '').toLowerCase()))
    .map(p => ({ ...p, events: p.events.sort((a, b) => b.created.localeCompare(a.created)) }))
    .sort((a, b) => score(b) - score(a))
    .slice(0, MAX * 2)

  // Last call and "back in market" for the short list only.
  await Promise.all(ranked.map(async p => {
    if (p.kind) return // notes and missed people don't need the activity lookups
    const c = await fub(key, 'GET', `calls?personId=${p.id}&limit=25`).catch(() => null)
    const calls = ((c && c.calls) || []).map(x => x.created).filter(Boolean).sort()
    p.lastCall = calls.length ? calls[calls.length - 1] : null
    if (!p.newLead && p.events.length) {
      const ev = await fub(key, 'GET', `events?personId=${p.id}&limit=50`).catch(() => null)
      const older = ((ev && ev.events) || []).map(e => e.created).filter(t => t && t < since).sort()
      const lastBefore = older.length ? older[older.length - 1] : null
      const quietCut = new Date(Date.now() - QUIET_DAYS * 864e5).toISOString()
      p.backInMarket = (lastBefore ? lastBefore < quietCut : (p.created && p.created < quietCut)) && (!p.lastCall || p.lastCall < quietCut)
    }
  }))
  ranked = ranked.sort((a, b) => score(b) - score(a)).slice(0, MAX)

  return {
    lists: lists.lists,
    signals: ranked.map(p => ({ personId: p.id, name: p.name, tag: tagOf(p), kind: p.kind || 'active', why: describe(p), at: (p.events[0] && p.events[0].created) || p.created })),
  }
}

// Outcomes logged from the card today, so handled people drop off until tomorrow.
export async function handledToday(agentId, today) {
  const rows = await sb(`call_signal_log?agent_id=eq.${agentId}&day=eq.${today}&select=fub_person_id`) || []
  return new Set(rows.map(r => String(r.fub_person_id)))
}

// Scheduled each weekday morning: save every linked agent's Clear Daily lists, so tomorrow's
// "Missed yesterday" works even if they never opened the Command Center today.
export async function snapshotLists(agentId, key, today) {
  const lists = await onTodaysLists(key, false)
  await listMemory(agentId, today, lists.ids)
  return lists.ids.size
}
