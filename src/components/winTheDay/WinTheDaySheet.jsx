import { useEffect, useState } from 'react'
import { authHeader, GOLD, s as ui } from './wtdUi'
import { printSheet } from './printSheet'

// The monthly Win the Day sheet. Laid out like the paper sheet, in the platform's look.
// The current month is the page; saved months are in the dropdown. Printing uses a light version.

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
const fmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o)
export const monthLabel = m => fmt(m + '-01', { month: 'long', year: 'numeric' })
export const range = (a, b) => `${fmt(a, { month: 'short', day: 'numeric' })} – ${fmt(b, a.slice(5, 7) === b.slice(5, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`

export default function WinTheDaySheet({ agentId, embedded, refreshKey }) {
  const [month, setMonth] = useState(null)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const q = new URLSearchParams({ action: 'sheet' })
        if (month) q.set('month', month)
        if (agentId) q.set('agent', agentId)
        const r = await fetch('/api/nurture?' + q, { headers: await authHeader() })
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'Could not load the sheet.')
        if (alive) { setData(j); setErr('') }
      } catch (e) { if (alive) setErr(e.message) }
    })()
    return () => { alive = false }
  }, [month, agentId, refreshKey])

  if (err) return <div style={ui.loading}>{err}</div>
  if (!data) return <div style={ui.loading}>Loading your sheet…</div>
  const sh = data.sheet
  const years = [...new Set(data.months.map(m => m.slice(0, 4)))]
  const curYear = sh.month.slice(0, 4)
  const yearMonths = data.months.filter(m => m.startsWith(curYear))
  const tag = m => m === data.current ? ' · current' : data.saved.includes(m) ? ' · saved' : ''

  return (
    <div style={embedded ? { ...ui.page, padding: 0, maxWidth: 'none' } : ui.page}>
      <div style={ui.head}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <label style={lbl}>Year
            <select value={curYear} onChange={e => setMonth(data.months.find(m => m.startsWith(e.target.value)))} style={{ ...sel, minWidth: 110 }}>
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label style={lbl}>Month
            <select value={sh.month} onChange={e => setMonth(e.target.value)} style={sel}>
              {yearMonths.map(m => <option key={m} value={m}>{fmt(m + '-01', { month: 'long' })}{tag(m)}</option>)}
            </select>
          </label>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: '#A8A8A8' }}>{data.agent}</span>
          <button style={ui.goldBtn} onClick={() => printSheet(data)}><i className="ti ti-download" aria-hidden="true" /> Download PDF</button>
        </div>
      </div>

      <div style={{ ...ui.card, padding: 0, gap: 0, overflow: 'hidden' }}>
        <div style={{ padding: '22px 24px 16px', borderBottom: `2px solid ${GOLD}`, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: '3px', lineHeight: 1 }}>WIN THE DAY</div>
          <div style={{ fontSize: 13, color: '#A8A8A8' }}>{data.agent} · {monthLabel(sh.month)}{data.practice ? ' · Practice month' : ''}</div>
        </div>

        {/* Nurtures */}
        <div style={{ background: '#0A0A0A', padding: '18px 24px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={pill}>WIN THE DAY WITH NURTURES</span>
            <span style={{ fontSize: 13 }}><b style={{ color: GOLD }}>{sh.counted}</b> of {sh.required} this month{sh.carriedOut ? ` · ${sh.carriedOut} carried into next month` : ''}{sh.carriedIn ? ` · ${sh.carriedIn} carried in from last month` : ''}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 18 }}>
            {sh.weeks.map((w, wi) => {
              const won = w.total >= sh.perWeek
              return (
                <div key={w.start} style={{ display: 'flex', flexDirection: 'column', gap: 8, borderLeft: '1px solid #333', paddingLeft: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span style={{ fontSize: 12, fontWeight: 600 }}>Week {wi + 1}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: won ? GOLD : '#A8A8A8' }}>{won ? 'Friday earned' : `${w.total} / ${sh.perWeek}`}</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#8A8A8A' }}>{[w.carriedIn ? `${w.carriedIn} carried in` : '', `${w.logged} logged`, w.carriedOut && wi < sh.weeks.length - 1 ? `${w.carriedOut} carried forward` : ''].filter(Boolean).join(' · ')}</div>
                  {DAYS.map((d, di) => (
                    <div key={d} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span style={{ fontSize: 11, color: '#A8A8A8' }}>{d}</span>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                        {[0, 1, 2].map(k => {
                          const b = w.boxes[di * 3 + k]
                          return (
                            <div key={k} title={b ? b.name : ''} style={{ height: 30, borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center', background: b ? GOLD : '#1E1E1E', border: b ? 'none' : '1px solid #333' }}>
                              {b && <i className="ti ti-check" aria-hidden="true" style={{ color: '#0A0A0A', fontSize: 16 }} />}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
          <div style={ui.hint}>Hover or tap a filled box to see who it was.</div>
        </div>

        {/* Appointments */}
        <Section title="WIN THE WEEK WITH APPOINTMENTS SET">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 18 }}>
            {sh.weeks.map((w, wi) => {
              const rows = [...w.appts]; while (rows.length < 4) rows.push(null)
              return (
                <div key={w.start} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11, color: '#A8A8A8', fontWeight: 600 }}>Week {wi + 1} · {w.appts.length} set · {w.appts.filter(a => a.met).length} met</div>
                  {rows.map((a, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ width: 14, height: 14, borderRadius: '50%', flexShrink: 0, boxSizing: 'border-box', ...(a ? (a.met ? { background: GOLD } : { border: `2px solid ${GOLD}` }) : { border: '1px dashed #555' }) }} />
                      <span style={{ flex: 1, background: '#161616', borderRadius: 6, padding: '7px 10px', fontSize: 12, color: a ? '#FFFFFF' : '#555' }}>{a ? `${a.name}${a.side ? ' · ' + a.side : ''}` : 'Open'}</span>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 11, color: '#A8A8A8', justifyContent: 'center' }}>
            <span><span style={{ ...legend, background: GOLD }} />Gone on</span>
            <span><span style={{ ...legend, border: `2px solid ${GOLD}` }} />Set, not yet met</span>
          </div>
        </Section>

        <Section title="WIN THE MONTH WITH CLIENTS TAKEN"><Slots list={sh.taken} min={4} /></Section>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
          <Section title="UNDER CONTRACT CLIENTS"><Slots list={sh.uc} min={3} /></Section>
          <Section title="CLOSED CLIENTS"><Slots list={sh.closed} min={2} gold /></Section>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', fontSize: 12, color: '#8A8A8A' }}>
        <span>{data.frozen ? 'Saved month. It stays as it was, even if a deal is edited in Follow Up Boss later.' : 'Live month. Updates from Follow Up Boss every 15 minutes.'}</span>
        {!data.frozen && <span>Saves permanently on the 1st of next month.</span>}
      </div>
    </div>
  )
}

function Section({ title, children }) {
  return (
    <div style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 14, borderTop: '1px solid #2a2a2a' }}>
      <div style={{ textAlign: 'center', fontSize: 13, letterSpacing: '0.1em', fontWeight: 600 }}>{title}</div>
      {children}
    </div>
  )
}

function Slots({ list, min, gold }) {
  const rows = [...list]; while (rows.length < min) rows.push(null)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12 }}>
      {rows.map((c, i) => (
        <div key={i} style={{ minHeight: 60, borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, ...(c ? { background: 'rgba(201,168,76,0.10)', border: `1px solid ${gold ? GOLD : 'rgba(201,168,76,0.5)'}` } : { border: '1px dashed #444', color: '#666' }) }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{c ? c.name : 'Open'}</span>
          {c && <span style={{ fontSize: 11, color: '#A8A8A8' }}>{[c.side, c.source, fmt(c.date, { month: 'short', day: 'numeric' })].filter(Boolean).join(' · ')}</span>}
        </div>
      ))}
    </div>
  )
}

const lbl = { display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, fontWeight: 600, color: '#A8A8A8' }
const sel = { height: 44, minWidth: 220, padding: '0 12px', borderRadius: 10, border: '1px solid #444', background: '#1E1E1E', color: '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 14, fontWeight: 600 }
const pill = { background: GOLD, color: '#0A0A0A', borderRadius: 20, padding: '7px 16px', fontSize: 11, fontWeight: 700, letterSpacing: '0.06em' }
const legend = { width: 12, height: 12, borderRadius: '50%', display: 'inline-block', marginRight: 6, verticalAlign: 'middle', boxSizing: 'border-box' }
