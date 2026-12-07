import { authHeader, GOLD } from './wtdUi'

// Shared bits for the 1:1 screens.
export const fmtDate = (iso, o = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', o)
export const money = n => (n == null ? '—' : '$' + Math.round(n).toLocaleString('en-US'))
// "2027-01-11T20:00" -> "Mon, Jan 11 at 8:00 PM"
export const dueLabel = due => `${fmtDate(due)} at ${Number(due.slice(11, 13)) % 12 || 12}:${due.slice(14, 16)} ${Number(due.slice(11, 13)) >= 12 ? 'PM' : 'AM'}`
export const submittedLabel = ts => new Date(ts).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })
// "Signed 2027-01-11" -> "Signed Jan 11"
export const tidyDates = t => String(t || '').replace(/(\d{4})-(\d{2})-(\d{2})/g, (m) => fmtDate(m, { month: 'short', day: 'numeric' }))

export const QUESTIONS = [
  ['challenge', "4. What's the biggest challenge keeping you from doing what you need to do?"],
  ['overcome', '5. What can you do to overcome that challenge?'],
  ['support', '6. How can I best support you, and where do you need more training?'],
]
export const WINS = [['winPersonal', 'One personal win'], ['winPro', 'One professional win'], ['grateful', "One thing you're grateful for"]]

export const STATE_COLOR = { held: '#7CC98A', ready: '#7CC98A', not_yet: GOLD, not_prepared: '#F08A8A', cancelled: '#A8A8A8' }
export const RESULT_LABEL = { done: 'Did it', missed: 'Didn’t', cause: 'Didn’t · for cause', unmarked: 'Not marked', open: 'Open' }
export const RESULT_COLOR = { done: '#7CC98A', missed: '#F08A8A', unmarked: '#F08A8A', cause: '#A8A8A8', open: GOLD }
export const LEVEL_COLOR = { ok: '#7CC98A', watch: GOLD, risk: '#F08A8A' }

export async function ooGet(params) {
  const r = await fetch('/api/wig?' + new URLSearchParams(params), { headers: await authHeader() })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Could not load.')
  return j
}
export async function ooPost(body) {
  const r = await fetch('/api/wig', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Could not save.')
  return j
}

export const pill = color => ({ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, borderRadius: 999, padding: '4px 12px', color, border: `1px solid ${color}66`, background: `${color}1A` })
export const field = { width: '100%', boxSizing: 'border-box', minHeight: 44, borderRadius: 10, border: '1px solid #444', background: '#0A0A0A', color: '#FFFFFF', padding: '10px 12px', fontFamily: 'Montserrat, sans-serif', fontSize: 14 }
export const listRow = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#0A0A0A', borderRadius: 8, padding: '9px 12px', fontSize: 13 }
export const histRow = { display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13, padding: '8px 0', borderBottom: '1px solid #2a2a2a' }

// My Wins, printed on a light page.
export function printWins(name, year, wins) {
  const w = window.open('', '_blank')
  if (!w) return
  const esc = t => String(t || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)} · Wins ${year}</title>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&display=swap" rel="stylesheet">
<style>body{font-family:Montserrat,sans-serif;color:#111;margin:40px;max-width:720px}h1{font-size:26px;margin:0 0 4px}
.sub{color:#666;font-size:13px;margin-bottom:24px}.w{padding:10px 0;border-bottom:1px solid #ddd;font-size:14px}
.k{font-size:11px;color:#8a6d1f;font-weight:700;text-transform:uppercase;letter-spacing:.06em}</style></head><body>
<h1>${esc(name)}: my wins</h1><div class="sub">${year} · ${wins.length} wins · Agentship</div>
${wins.map(x => `<div class="w"><div class="k">${esc(new Date(x.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))} · ${esc(x.kind)}</div>${esc(x.text)}</div>`).join('')}
<script>window.onload=()=>window.print()<\/script></body></html>`)
  w.document.close()
}
