import { useEffect, useState } from 'react'
import { GOLD, s as ui } from './wtdUi'
import { fmtDate, money, ooGet, ooPost, field, RESULT_LABEL, RESULT_COLOR } from './ooUi'
import PhaseBox from './PhaseBox'

// Agent Year (leaders only), from Kalie's mockup: commitment status, the year at a glance,
// the full commitment record with "for cause" marking, and the year-end wins book.
// Opened from My Agents in the Leader Portal.

const LEVELS = [['ok', 'On track', '0 to 1 counted'], ['watch', 'Watch', '2 counted'], ['risk', 'At risk of a PIP', '3 or more counted']]

// compact (Dec 18, 2026): only the commitment record and the wins book, for the coaching page.
export default function AgentYear({ agentId, onClose, onOpenOneOnOne, compact }) {
  const [year, setYear] = useState(null)
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [reasons, setReasons] = useState({})

  async function load(y = year) {
    try { const j = await ooGet(y ? { action: 'oo_year', agent: agentId, year: y } : { action: 'oo_year', agent: agentId }); setD(j); setErr('') }
    catch (e) { setErr(e.message) }
  }
  useEffect(() => { setYear(null); load(null) }, [agentId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div style={wrap}><div style={ui.hint}>{err}</div></div>
  if (!d) return <div style={wrap}><div style={ui.hint}>Loading the year…</div></div>

  const g = d.glance
  const first = d.agent.first
  const flash = t => { setNote(t); setTimeout(() => setNote(''), 3000) }
  async function mark(item, cause) {
    try {
      await ooPost({ action: 'oo_cause', kind: item.kind, id: item.id, cause, reason: cause ? (reasons[item.kind + item.id] ?? item.reason ?? '') : '' })
      flash(cause ? 'Marked for cause. It stays on the record but doesn’t count.' : 'Marked as a miss.')
      await load()
    } catch (e) { flash(e.message) }
  }
  const thisYear = Number(d.today.slice(0, 4))

  return (
    <div style={wrap}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <div style={ui.label}>{compact ? 'Commitment record and wins · leaders only' : 'Agent Year · leaders only'}</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{d.agent.name} · {d.year}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select aria-label="Year" value={d.year} onChange={e => { setYear(e.target.value); load(e.target.value) }} style={{ ...field, width: 'auto', minHeight: 40, fontSize: 13 }}>
            {[thisYear + 1, thisYear, thisYear - 1].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          {onOpenOneOnOne && <button style={ui.ghostBtnSm} onClick={onOpenOneOnOne}><i className="ti ti-messages" aria-hidden="true" /> 1:1s</button>}
          {onClose && <button style={ui.ghostBtnSm} onClick={onClose}><i className="ti ti-x" aria-hidden="true" /> Close</button>}
        </div>
      </div>
      {note && <div role="status" style={{ ...ui.hint, color: GOLD, marginBottom: 10 }}>{note}</div>}

      {!compact && d.phase && <div style={{ marginBottom: 14 }}><PhaseBox key={`${d.phase.phase}-${d.phase.focus}`} agentId={agentId} first={first} phase={d.phase} canEdit={d.canEdit} onChanged={() => load()} /></div>}
      {!compact && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 14, marginBottom: 14 }}>
        <section style={{ ...ui.card, background: '#0A0A0A' }}>
          <div style={{ ...ui.label, color: GOLD }}>Commitment status</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {LEVELS.map(([k, name, range]) => {
              const on = d.status.level === k
              return (
                <div key={k} style={{ borderRadius: 10, padding: 10, textAlign: 'center', fontSize: 12, border: on ? `2px solid ${GOLD}` : '1px solid #3A3A3A', color: on ? GOLD : '#A8A8A8', fontWeight: on ? 700 : 400 }}>
                  {name}<br /><span style={{ fontSize: 11, fontWeight: 400 }}>{range}</span>
                </div>
              )
            })}
          </div>
          <div style={{ fontSize: 14 }}>
            <b>{d.status.misses} counted miss{d.status.misses === 1 ? '' : 'es'} in the last 6 weeks.</b>{' '}
            {d.excused ? `${d.excused} marked for cause, so not counted.` : 'Mark each miss for cause or not below.'}
          </div>
          <div style={ui.hint}>Counts WIG commitments, 1:1 actions and 1:1 prep over a rolling 6 weeks. Misses marked for cause stay on the record but don’t count toward PIP risk. {first} sees their status, never your reasons.</div>
        </section>
        <section style={ui.card}>
          <div style={ui.label}>Year at a glance</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            <Big v={g.of ? `${g.kept} of ${g.of}` : '—'} l="Commitments kept" />
            <Big v={g.ooOf ? `${g.ooHeld} of ${g.ooOf}` : '—'} l="1:1s held" />
            <Big v={g.weeksWon} l="Weeks won" />
          </div>
          <div style={{ fontSize: 13 }}>
            Plan: {g.planTx != null
              ? <><b>{g.actualTx} of {g.planTx} closings</b> · {money(g.actualGci)} of {money(g.planGci)}</>
              : <><b>{g.actualTx} closings</b> · {money(g.actualGci)} <span style={ui.hint}>(no locked plan for {d.year})</span></>}
          </div>
          <div style={ui.hint}>Weeks won = Win the Day weeks at or above the nurture standard.</div>
        </section>
      </div>}
      {compact && (
        <div style={{ ...ui.hint, marginBottom: 12 }}>
          {d.status.misses} counted miss{d.status.misses === 1 ? '' : 'es'} in the last 6 weeks. 2 is Watch, 3 or more is at risk of a PIP. Mark each miss for cause or not below; {first} sees their status, never your reasons.
        </div>
      )}

      <section style={{ ...ui.card, marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 17, fontWeight: 700 }}>Commitment record</div>
          <span style={ui.hint}>The whole year, newest first</span>
        </div>
        {d.record.length ? (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr style={{ textAlign: 'left', borderBottom: `1px solid ${GOLD}` }}>
                {['Date', 'From', 'Commitment', 'Result', 'For cause?'].map(h => <th key={h} style={th}>{h}</th>)}
              </tr></thead>
              <tbody>{d.record.map(i => {
                const miss = ['missed', 'unmarked', 'cause'].includes(i.state)
                const key = i.kind + i.id
                return (
                  <tr key={key} style={{ borderBottom: '1px solid #2a2a2a', verticalAlign: 'top' }}>
                    <td style={td}>{fmtDate(i.meeting_date, { month: 'short', day: 'numeric' })}</td>
                    <td style={{ ...td, color: '#A8A8A8', whiteSpace: 'nowrap' }}>{i.kind}</td>
                    <td style={td}>{i.text}</td>
                    <td style={td}><span style={{ color: RESULT_COLOR[i.state], fontWeight: 700, whiteSpace: 'nowrap' }}>{i.kind === '1:1 prep' && i.state === 'done' ? 'Ready' : RESULT_LABEL[i.state]}</span></td>
                    <td style={{ ...td, minWidth: 230 }}>
                      {miss && (d.canEdit ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button onClick={() => mark(i, true)} style={pick(i.state === 'cause')}>For cause</button>
                            <button onClick={() => mark(i, false)} style={pick(i.state !== 'cause')}>No cause</button>
                          </div>
                          {i.state === 'cause' && (
                            <input aria-label="Reason (leaders only)" placeholder="Reason, leaders only (family emergency, closing day)"
                              value={reasons[key] ?? i.reason ?? ''} onChange={e => setReasons(r => ({ ...r, [key]: e.target.value }))}
                              onBlur={() => (reasons[key] ?? i.reason) !== i.reason && mark(i, true)}
                              style={{ ...field, minHeight: 36, fontSize: 12 }} />
                          )}
                        </div>
                      ) : (i.state === 'cause' ? <span style={ui.hint}>{i.reason || 'For cause'}</span> : null))}
                    </td>
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
        ) : <div style={ui.hint}>No commitments answered yet this year.</div>}
      </section>

      <section style={ui.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700 }}>Year-end wins book · {d.year}</div>
            <div style={ui.hint}>Leaders only. Every win, gratitude and WIG lesson from the year, ready to print as a December surprise.</div>
          </div>
          <button style={ui.goldBtn} disabled={!d.book.length} onClick={() => printBook(d.agent.name, d.year, d.book)}>Print their year of wins</button>
        </div>
        {d.book.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 12 }}>
            {d.book.map((w, i) => (
              <div key={i} style={{ border: '1px solid #2a2a2a', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: GOLD }}>{fmtDate(w.date, { month: 'short', day: 'numeric' })} · {w.kind}</div>
                {w.kind === '1:1' ? (
                  <>
                    {w.personal && <div><b>Personal:</b> {w.personal}</div>}
                    {w.pro && <div><b>Professional:</b> {w.pro}</div>}
                    {w.grateful && <div><b>Grateful for:</b> {w.grateful}</div>}
                  </>
                ) : (
                  <>
                    {w.win && <div><b>Win:</b> {w.win}</div>}
                    {w.lesson && <div><b>Lesson:</b> {w.lesson}</div>}
                  </>
                )}
              </div>
            ))}
          </div>
        ) : <div style={ui.hint}>Wins from 1:1 prep and WIG collect here as the year goes.</div>}
      </section>
    </div>
  )
}

function Big({ v, l }) {
  return <div><div style={{ fontSize: 24, fontWeight: 700 }}>{v}</div><div style={{ fontSize: 12, color: '#A8A8A8' }}>{l}</div></div>
}

function printBook(name, year, book) {
  const w = window.open('', '_blank')
  if (!w) return
  const esc = t => String(t || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  const day = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
  const line = (k, v) => (v ? `<p><b>${k}</b> ${esc(v)}</p>` : '')
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)} · ${year} wins</title>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600&family=Montserrat:wght@400;600;700&display=swap" rel="stylesheet">
<style>body{font-family:Montserrat,sans-serif;color:#111;margin:48px auto;max-width:720px;padding:0 24px}
h1{font-family:'Cormorant Garamond',serif;font-size:44px;margin:0}.sub{color:#8a6d1f;font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:12px;margin:6px 0 32px}
.e{break-inside:avoid;border-top:1px solid #ddd;padding:14px 0}.d{font-size:12px;font-weight:700;color:#8a6d1f;text-transform:uppercase;letter-spacing:.06em}
p{margin:6px 0;font-size:14px;line-height:1.5}</style></head><body>
<h1>${esc(name)}</h1><div class="sub">A year of wins · ${year} · Agentship</div>
${book.map(b => `<div class="e"><div class="d">${day(b.date)} · ${b.kind}</div>${b.kind === '1:1' ? line('Personal:', b.personal) + line('Professional:', b.pro) + line('Grateful for:', b.grateful) : line('Win:', b.win) + line('Lesson:', b.lesson)}</div>`).join('')}
<script>window.onload=()=>window.print()<\/script></body></html>`)
  w.document.close()
}

const wrap = { borderTop: '1px solid #2a2a2a', background: '#111111', padding: '22px 24px 28px', fontFamily: 'Montserrat, sans-serif', color: '#FFFFFF', marginTop: 18, borderRadius: 12 }
const th = { padding: '10px 8px', fontSize: 10.5, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#A8A8A8', fontWeight: 600 }
const td = { padding: '10px 8px' }
const pick = on => ({ minHeight: 34, padding: '0 10px', borderRadius: 8, fontFamily: 'Montserrat, sans-serif', fontSize: 12, fontWeight: 700, cursor: 'pointer',
  border: `1px solid ${on ? GOLD : '#444'}`, background: on ? GOLD : 'transparent', color: on ? '#0A0A0A' : '#FFFFFF' })
