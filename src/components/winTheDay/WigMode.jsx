import { useEffect, useRef, useState } from 'react'
import { authHeader, GOLD, tone, s as ui } from './wtdUi'

// WIG (leader view): the leader runs the weekly (or every-other-week) WIG from here.
// Layout follows Kalie's approved mockup, in the platform's own look.
// Data comes from /api/wig?action=leader.

const fmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o)
const long = iso => fmt(iso, { weekday: 'long', month: 'short', day: 'numeric' })
const short = iso => fmt(iso, { month: 'short', day: 'numeric' })
const COLS = [['n', 'Nurtures'], ['set', 'Appts set'], ['met', 'Gone on'], ['taken', 'Taken'], ['uc', 'Under contract'], ['closed', 'Closed']]
const STEPS = [
  ['Read your six numbers', 'Month to date, out loud, in order'],
  ['One win, one lesson', 'One sentence each'],
  ['Last commitment: kept or missed?', 'One word. No story.'],
  ['One commitment until next WIG', 'Specific enough to answer yes or no'],
]
const RESULTS = [['done', 'Did it'], ['missed', 'Didn’t'], ['cause', 'Didn’t · for cause']]
const LEVEL = { ok: '#7CC98A', watch: GOLD, risk: '#F08A8A' }

async function post(body) {
  const r = await fetch('/api/wig', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Could not save.')
  return j
}

export default function WigMode() {
  const [cohort, setCohort] = useState(null)
  const [date, setDate] = useState(null)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [drafts, setDrafts] = useState({}) // agentId -> commitment text being typed

  async function load(c = cohort, d = date) {
    try {
      const q = new URLSearchParams({ action: 'leader' })
      if (c) q.set('cohort', c)
      if (d) q.set('date', d)
      const r = await fetch('/api/wig?' + q, { headers: await authHeader() })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Could not load the WIG.')
      setData(j); setErr(''); setDrafts({})
    } catch (e) { setErr(e.message) }
  }
  useEffect(() => { load() }, [cohort, date]) // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div style={ui.loading}>{err}</div>
  if (!data) return <div style={ui.loading}>Loading the WIG…</div>
  if (!data.groups.length) return <div style={ui.page}><h1 style={ui.h1}>WIG</h1><div style={ui.hint}>You don’t lead a WIG group yet. Ask operations@agentship.com to set one up.</div></div>

  const m = data.meeting
  const edit = data.canEdit
  const flash = t => { setNote(t); setTimeout(() => setNote(''), 2500) }

  async function act(action, extra = {}) {
    try { await post({ action, cohortId: data.cohort.id, meetingDate: m.date, ...extra }); await load() }
    catch (e) { flash(e.message) }
  }
  async function mark(row, result) {
    const next = row.last.result === result ? null : result // tapping the chosen one again clears it
    setData(d => ({ ...d, rows: d.rows.map(r => r.id === row.id ? { ...r, last: { ...r.last, result: next, state: next || 'open' } } : r) }))
    try {
      const j = await post({ action: 'mark', cohortId: data.cohort.id, agentId: row.id, meetingDate: row.last.meetingDate, result: next })
      setData(d => ({ ...d, rows: d.rows.map(r => r.id === row.id ? { ...r, status: j.status } : r) }))
    } catch (e) { flash(e.message); load() }
  }
  async function saveCommitment(row) {
    const text = drafts[row.id]
    if (text === undefined || text === row.now.commitment) return
    try {
      await post({ action: 'save', cohortId: data.cohort.id, agentId: row.id, meetingDate: m.date, commitment: text })
      setData(d => ({ ...d, rows: d.rows.map(r => r.id === row.id ? { ...r, now: { ...r.now, commitment: text } } : r) }))
      flash('Saved')
    } catch (e) { flash(e.message) }
  }

  const range = `${short(data.range.from)} – ${fmt(data.range.through, { day: 'numeric' })}`
  const cadence = data.cohort.cadenceWeeks === 1 ? 'next week' : 'the next WIG'

  return (
    <div style={{ ...ui.page, maxWidth: 1240 }}>
      <div style={ui.head}>
        <div>
          <h1 style={ui.h1}>{data.cohort.name}</h1>
          <div style={ui.sub}>
            {long(m.date)} · 30 minutes · {data.cohort.cadence}{data.cohort.leader ? ` · Led by ${data.cohort.leader}` : ''} · {data.health.seats} of {data.health.of} seats
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {data.groups.length > 1 && (
            <select aria-label="Switch group" value={data.cohort.id} onChange={e => { setCohort(e.target.value); setDate(null) }} style={sel}>
              {data.groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          )}
          <select aria-label="Meeting" value={m.date} onChange={e => setDate(e.target.value)} style={sel}>
            {data.meetings.map(x => <option key={x.date} value={x.date}>{short(x.date)}{x.date > data.today ? ' · next' : x.date === data.today ? ' · today' : ''}{x.cancelled ? ' · called off' : ''}</option>)}
          </select>
          {edit && !m.cancelled && (m.started
            ? <span style={chip}><i className="ti ti-player-play" aria-hidden="true" /> WIG started</span>
            : <button style={ui.goldBtn} onClick={() => act('start')}>Start WIG</button>)}
        </div>
      </div>

      {note && <div role="status" style={{ ...ui.hint, color: GOLD }}>{note}</div>}

      {m.cancelled ? (
        <div style={ui.banner}>
          <i className="ti ti-calendar-off" aria-hidden="true" style={{ color: GOLD, fontSize: 20 }} />
          <div style={{ flex: 1 }}>
            <b>No WIG on {short(m.date)}.</b>{m.cancelledReason ? ` ${m.cancelledReason}.` : ''} Commitments carry to the next meeting.
          </div>
          {edit && <button style={ui.ghostBtnSm} onClick={() => act('restore')}>Put it back</button>}
        </div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {STEPS.map(([t, d], i) => (
              <div key={t} style={{ ...ui.card, flexDirection: 'row', alignItems: 'center', gap: 12, padding: '14px 16px' }}>
                <div style={stepDot}>{i + 1}</div>
                <div><div style={{ fontSize: 14, fontWeight: 700 }}>{t}</div><div style={{ fontSize: 12, color: '#A8A8A8' }}>{d}</div></div>
              </div>
            ))}
          </div>

          <div style={{ ...ui.banner, justifyContent: 'space-between', flexWrap: 'wrap', fontSize: 13 }}>
            <span><b style={{ color: GOLD }}>Numbers first.</b> The story goes to the 1:1.</span>
            <span style={{ color: '#A8A8A8' }}>Live from Follow Up Boss · {range} · Small number = target to date (standard, or the agent’s plan if higher)</span>
          </div>

          <Legend />

          <div style={{ overflowX: 'auto', border: '0.5px solid #2a2a2a', borderRadius: 12 }}>
            <table style={{ width: '100%', minWidth: 1100, borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ background: '#161616', textAlign: 'left' }}>
                  <th style={th}>Agent</th>
                  {COLS.map(([k, l]) => <th key={k} style={{ ...th, padding: '12px 10px' }}>{l}</th>)}
                  <th style={{ ...th, padding: '12px 10px' }}>Last commitment</th>
                  <th style={th}>Commitment until {cadence}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={r.id} style={{ borderTop: '1px solid #2a2a2a', background: i % 2 ? '#111111' : 'transparent', verticalAlign: 'top' }}>
                    <td style={{ padding: '14px 16px', minWidth: 150 }}>
                      <div style={{ fontWeight: 700 }}>{r.name}</div>
                      <div style={{ fontSize: 11, color: LEVEL[r.status.level], marginTop: 3 }}>
                        {r.status.label}{r.status.misses ? ` · ${r.status.misses} missed` : ''}
                      </div>
                      {!r.numbers.linked && <div style={{ fontSize: 11, color: '#8A8A8A' }}>Not linked to Follow Up Boss</div>}
                    </td>
                    {COLS.map(([k]) => <td key={k} style={{ padding: '14px 10px' }}><Num x={r.numbers[k]} /></td>)}
                    <td style={{ padding: '14px 10px', minWidth: 230 }}>
                      {r.last ? (
                        <>
                          <div style={{ fontSize: 12, color: '#CFCFCF', marginBottom: 8, maxWidth: 230, lineHeight: 1.45 }}>{r.last.text}</div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {RESULTS.map(([v, l]) => (
                              <button key={v} disabled={!edit} onClick={() => mark(r, v)} aria-pressed={r.last.result === v}
                                style={{ ...resultBtn, ...(r.last.result === v ? resultOn[v] : {}), cursor: edit ? 'pointer' : 'default' }}>{l}</button>
                            ))}
                          </div>
                        </>
                      ) : <div style={ui.hint}>{m.first ? 'First WIG. Nothing to report yet.' : 'No commitment last time.'}</div>}
                    </td>
                    <td style={{ padding: '14px 16px', minWidth: 240 }}>
                      <input aria-label={`Commitment for ${r.name}`} disabled={!edit}
                        value={drafts[r.id] ?? r.now.commitment}
                        onChange={e => setDrafts(d => ({ ...d, [r.id]: e.target.value }))}
                        onBlur={() => saveCommitment(r)}
                        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                        placeholder="One specific commitment" style={input} />
                      {(r.now.win || r.now.lesson) && (
                        <div style={{ fontSize: 11, color: '#A8A8A8', marginTop: 6, lineHeight: 1.5 }}>
                          {r.now.win && <div><b style={{ color: '#CFCFCF' }}>Win:</b> {r.now.win}</div>}
                          {r.now.lesson && <div><b style={{ color: '#CFCFCF' }}>Lesson:</b> {r.now.lesson}</div>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 16 }}>
        <section style={ui.card}>
          <div style={{ ...ui.label, color: GOLD }}>Take to the 1:1, not this room</div>
          {data.flags.length ? data.flags.map((f, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, fontSize: 13, lineHeight: 1.5 }}>
              <i className="ti ti-flag" aria-hidden="true" style={{ color: GOLD, marginTop: 2 }} />
              <div><b>{f.who}</b>: {f.text}</div>
            </div>
          )) : <div style={ui.hint}>Nothing flagged this month.</div>}
        </section>
        <section style={ui.card}>
          <div style={{ ...ui.label, color: GOLD }}>Group health</div>
          <Line l="Seats" v={`${data.health.seats} of ${data.health.of} · splits at ${data.health.of + 1}`} />
          <Line l="Commitments kept, last 4 meetings" v={data.health.keptOf ? `${data.health.kept} of ${data.health.keptOf}` : '—'} />
          <Line l="1:1s held vs cancelled (not prepared), last 8 weeks" v={`${data.health.ooHeld || 0} held · ${data.health.ooNotPrepared || 0} cancelled`} />
          {data.health.leaderTrigger && <Line l="Collective leader trigger" v={data.health.leaderTrigger} last />}
          {edit && !m.cancelled && m.date >= data.today && (
            <button style={{ ...ui.ghostBtnSm, alignSelf: 'flex-start', marginTop: 4 }}
              onClick={() => { const why = window.prompt('Calling off this WIG. Reason (optional), for example "Holiday":'); if (why !== null) act('cancel', { reason: why }) }}>
              No WIG on {short(m.date)}
            </button>
          )}
        </section>
      </div>
    </div>
  )
}

export function Num({ x, size = 20 }) {
  if (!x) return <span style={{ color: '#666' }}>—</span>
  const t = tone(x.v, x.t)
  return (
    <div>
      <div style={{ fontSize: size, fontWeight: 700, color: t.color, whiteSpace: 'nowrap' }}>{t.icon} {x.v}</div>
      <div style={{ fontSize: 11, color: '#8A8A8A' }}>of {x.t}</div>
    </div>
  )
}

export function Legend() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, fontSize: 12, color: '#A8A8A8' }}>
      <span><b style={{ color: tone(0, 1).color }}>▼ Red</b> behind target</span>
      <span><b style={{ color: GOLD }}>● Gold</b> right on target</span>
      <span><b style={{ color: tone(1, 0).color }}>▲ Green</b> above target</span>
    </div>
  )
}

function Line({ l, v, last }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, paddingBottom: last ? 0 : 8, borderBottom: last ? 'none' : '1px solid #2a2a2a' }}>
      <span>{l}</span><b>{v}</b>
    </div>
  )
}

const sel = { minHeight: 44, padding: '0 12px', borderRadius: 10, border: '1px solid #444', background: '#161616', color: '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 13, fontWeight: 600 }
const chip = { display: 'flex', alignItems: 'center', gap: 6, minHeight: 44, padding: '0 14px', borderRadius: 10, border: `1px solid ${GOLD}`, color: GOLD, fontSize: 13, fontWeight: 700 }
const stepDot = { width: 32, height: 32, borderRadius: '50%', background: GOLD, color: '#0A0A0A', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }
const th = { padding: '12px 16px', fontSize: 10.5, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#A8A8A8', fontWeight: 600 }
const input = { width: '100%', boxSizing: 'border-box', minHeight: 40, borderRadius: 8, border: '1px solid #444', background: '#0A0A0A', color: '#FFFFFF', padding: '0 10px', fontFamily: 'Montserrat, sans-serif', fontSize: 13 }
const resultBtn = { minHeight: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #444', background: 'transparent', color: '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 12 }
const resultOn = {
  done: { background: GOLD, borderColor: GOLD, color: '#0A0A0A', fontWeight: 700 },
  missed: { background: 'rgba(240,138,138,0.15)', borderColor: '#F08A8A', color: '#F08A8A', fontWeight: 700 },
  cause: { background: '#2a2a2a', borderColor: '#888', color: '#FFFFFF', fontWeight: 700 },
}
