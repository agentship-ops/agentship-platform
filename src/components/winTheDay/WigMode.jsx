import { useEffect, useState } from 'react'
import { authHeader, GOLD, RED, GREEN, tone, s as ui } from './wtdUi'

// WIG (leader view), redesigned Dec 18, 2026 to work like the old WIG spreadsheet.
// The leader shares this screen on Zoom. One tab per agent; Next walks the group in order.
// Each agent: read the six numbers, one win and one lesson, last commitment (did it or not),
// new commitment. Anything the agent filled in before the WIG shows with a "From <name>" tag;
// anything blank shows as an empty red box for the leader to type in during the meeting.
// Then Group (everyone's commitments read back), Conversion Metrics, Leaderboard, End WIG.
// Data comes from /api/wig?action=leader and /api/wig?action=stats.

const fmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o)
const long = iso => fmt(iso, { weekday: 'long', month: 'short', day: 'numeric' })
const short = iso => fmt(iso, { month: 'short', day: 'numeric' })
const COLS = [['n', 'Nurtures'], ['set', 'Appts set'], ['met', 'Gone on'], ['taken', 'Taken'], ['uc', 'Under contract'], ['closed', 'Closed']]
const RESULTS = [['done', 'Did it'], ['missed', 'Didn’t'], ['cause', 'Didn’t · for cause']]
const RESULT_STYLE = { done: [GOLD, '#0A0A0A'], missed: [RED, '#0A0A0A'], cause: ['#555', '#FFFFFF'] }
const PREP_COLOR = { full: GREEN, part: GOLD, none: RED }
const GROUP = -1, CONV = -2, BOARD = -3

function timeLabel(t) {
  if (!t) return ''
  const [h, m] = String(t).split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
function addMinutes(t, mins) {
  const [h, m] = String(t).split(':').map(Number)
  const x = h * 60 + m + mins
  return `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`
}
const prepState = r => { const n = ['win', 'lesson', 'commitment'].filter(k => r.fromAgent && r.fromAgent[k]).length; return n === 3 ? 'full' : n ? 'part' : 'none' }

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
  const [stats, setStats] = useState(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [tab, setTab] = useState(0)
  const [drafts, setDrafts] = useState({}) // `${agentId}:${field}` -> text being typed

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
  useEffect(() => { load(); setStats(null); setTab(0) }, [cohort, date]) // eslint-disable-line react-hooks/exhaustive-deps

  // Leaderboard and Conversion Metrics load the first time either tab opens.
  useEffect(() => {
    if (!data || !data.cohort || stats || (tab !== CONV && tab !== BOARD)) return
    ;(async () => {
      try {
        const q = new URLSearchParams({ action: 'stats', cohort: data.cohort.id, date: data.meeting.date })
        const r = await fetch('/api/wig?' + q, { headers: await authHeader() })
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'Could not load the numbers.')
        setStats(j)
      } catch (e) { setStats({ error: e.message }) }
    })()
  }, [tab, data, stats])

  if (err) return <div style={ui.loading}>{err}</div>
  if (!data) return <div style={ui.loading}>Loading the WIG…</div>
  if (!data.groups.length) return <div style={ui.page}><h1 style={ui.h1}>WIG</h1><div style={ui.hint}>You don’t lead a WIG group yet. Ask operations@agentship.com to set one up.</div></div>

  const m = data.meeting
  const rows = data.rows
  const edit = data.canEdit
  const flash = t => { setNote(t); setTimeout(() => setNote(''), 2500) }
  const go = i => { setTab(i); window.scrollTo(0, 0) }

  async function act(action, extra = {}) {
    try { await post({ action, cohortId: data.cohort.id, meetingDate: m.date, ...extra }); await load() }
    catch (e) { flash(e.message) }
  }
  function setRow(id, fn) { setData(d => ({ ...d, rows: d.rows.map(r => r.id === id ? fn(r) : r) })) }
  async function saveField(row, field) {
    const key = `${row.id}:${field}`
    const text = drafts[key]
    if (text === undefined || text === row.now[field]) return
    try {
      await post({ action: 'save', cohortId: data.cohort.id, agentId: row.id, meetingDate: m.date, [field]: text })
      setRow(row.id, r => ({ ...r, now: { ...r.now, [field]: text }, fromAgent: { ...r.fromAgent, [field]: false } }))
      setDrafts(d => { const x = { ...d }; delete x[key]; return x })
      flash('Saved')
    } catch (e) { flash(e.message) }
  }
  async function mark(row, result) {
    const next = row.last.result === result ? null : result // tapping the chosen one again clears it
    setRow(row.id, r => ({ ...r, last: { ...r.last, result: next } }))
    try { await post({ action: 'mark', cohortId: data.cohort.id, agentId: row.id, meetingDate: row.last.meetingDate, result: next }) }
    catch (e) { flash(e.message); load() }
  }
  async function saveReason(row) {
    const key = `${row.id}:reason`
    const text = drafts[key]
    if (text === undefined || text === row.causeReason) return
    try {
      await post({ action: 'mark', cohortId: data.cohort.id, agentId: row.id, meetingDate: row.last.meetingDate, result: 'cause', reason: text })
      setRow(row.id, r => ({ ...r, causeReason: text }))
      flash('Saved')
    } catch (e) { flash(e.message) }
  }

  const when = data.cohort.time ? `${timeLabel(data.cohort.time)} to ${timeLabel(addMinutes(data.cohort.time, data.cohort.minutes || 30))}` : ''
  const prepared = rows.filter(r => prepState(r) === 'full').length
  const nextDue = long(m.next)

  return (
    <div style={{ ...ui.page, maxWidth: 1100 }}>
      <div style={ui.head}>
        <div>
          <h1 style={{ ...ui.h1, fontSize: 26 }}>WIG</h1>
          <div style={ui.sub}>
            {data.cohort.name} · {long(m.date)}{when ? ` · ${when}` : ''} · Share this screen on Zoom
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
          {!m.cancelled && (m.ended
            ? <span style={chip}><i className="ti ti-check" aria-hidden="true" /> WIG ended</span>
            : m.started
              ? <span style={chip}><span style={dot} /> WIG is live</span>
              : edit && <button style={ui.goldBtn} onClick={() => act('start')}>Start WIG</button>)}
        </div>
      </div>

      {note && <div role="status" style={{ ...ui.hint, color: GOLD }}>{note}</div>}

      {m.cancelled ? (
        <div style={ui.banner}>
          <i className="ti ti-calendar-off" aria-hidden="true" style={{ color: GOLD, fontSize: 20 }} />
          <div style={{ flex: 1 }}><b>No WIG on {short(m.date)}.</b>{m.cancelledReason ? ` ${m.cancelledReason}.` : ''} Commitments carry to the next meeting.</div>
          {edit && <button style={ui.ghostBtnSm} onClick={() => act('restore')}>Put it back</button>}
        </div>
      ) : !rows.length ? (
        <div style={ui.dashed}><b>No one is in this group yet.</b><div style={ui.hint}>Add members in Headquarters › Coaching › Standards & Groups.</div></div>
      ) : (
        <>
          <div style={{ ...ui.card, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '12px 16px', fontSize: 13 }}>
            <span><b>Prep:</b> {prepared} of {rows.length} came prepared</span>
            <span style={{ ...ui.hint, marginLeft: 'auto', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <span><span style={{ color: GREEN }}>●</span> all filled in</span>
              <span><span style={{ color: GOLD }}>●</span> part</span>
              <span><span style={{ color: RED }}>●</span> nothing yet</span>
            </span>
          </div>

          <div role="tablist" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', borderBottom: '1px solid #2a2a2a', paddingBottom: 12 }}>
            {rows.map((r, i) => (
              <button key={r.id} role="tab" aria-selected={tab === i} onClick={() => go(i)} style={{ ...tabBtn, ...(tab === i ? tabOn : {}) }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: PREP_COLOR[prepState(r)] }} />{r.first || r.name}
              </button>
            ))}
            {[[GROUP, 'Group'], [CONV, 'Conversion Metrics'], [BOARD, 'Leaderboard']].map(([i, l]) => (
              <button key={i} role="tab" aria-selected={tab === i} onClick={() => go(i)} style={{ ...tabBtn, ...(tab === i ? tabOn : {}) }}>{l}</button>
            ))}
          </div>

          {tab >= 0 && rows[tab] && (
            <AgentPage row={rows[tab]} edit={edit} drafts={drafts} setDrafts={setDrafts} saveField={saveField} mark={mark} saveReason={saveReason}
              nextDue={nextDue} first={m.first}
              prev={tab > 0 ? rows[tab - 1] : null} next={tab < rows.length - 1 ? rows[tab + 1] : null}
              onPrev={() => go(tab - 1)} onNext={() => go(tab < rows.length - 1 ? tab + 1 : GROUP)} />
          )}
          {tab === GROUP && <GroupPage rows={rows} drafts={drafts} onOpen={go} onBack={() => go(rows.length - 1)} onNext={() => go(CONV)} />}
          {tab === CONV && <ConversionPage stats={stats} onBack={() => go(GROUP)} onNext={() => go(BOARD)} />}
          {tab === BOARD && <LeaderboardPage stats={stats} onBack={() => go(CONV)}
            end={edit && m.started && !m.ended ? () => act('end') : null} ended={m.ended} />}

          {edit && !m.started && m.date >= data.today && (
            <button style={{ ...ui.ghostBtnSm, alignSelf: 'flex-start' }}
              onClick={() => { const why = window.prompt('Calling off this WIG. Reason (optional), for example "Holiday":'); if (why !== null) act('cancel', { reason: why }) }}>
              No WIG on {short(m.date)}
            </button>
          )}
        </>
      )}
    </div>
  )
}

function Step({ n, title, tag }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={stepDot}>{n}</div>
        <div style={{ ...ui.label, color: GOLD, fontSize: 11 }}>{title}</div>
      </div>
      {tag}
    </div>
  )
}

function Tag({ row, field }) {
  if (row.fromAgent && row.fromAgent[field]) return <span style={{ ...tagStyle, background: 'rgba(124,201,138,0.15)', color: GREEN }}>From {row.first || 'the agent'} before WIG</span>
  if (!row.now[field]) return <span style={{ ...tagStyle, background: 'rgba(240,138,138,0.15)', color: RED }}>Not filled in · type it now</span>
  return null
}

function AgentPage({ row, edit, drafts, setDrafts, saveField, mark, saveReason, nextDue, first, prev, next, onPrev, onNext }) {
  const val = f => drafts[`${row.id}:${f}`] ?? row.now[f]
  const set = f => e => setDrafts(d => ({ ...d, [`${row.id}:${f}`]: e.target.value }))
  const blank = f => !String(val(f) || '').trim()
  const box = f => ({ ...field, ...(blank(f) ? { border: `1.5px dashed ${RED}` } : {}) })
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-0.4px' }}>{row.name}</div>
        {!row.numbers.linked && <div style={ui.hint}>Not linked to Follow Up Boss, so the numbers below are empty.</div>}
      </div>

      <section style={{ ...ui.card, padding: 20 }}>
        <Step n={1} title="Read your six numbers" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12 }}>
          {COLS.map(([k, l]) => {
            const x = row.numbers[k], t = tone(x.v, x.t)
            return (
              <div key={k} style={{ background: '#0A0A0A', borderRadius: 12, padding: '16px 14px' }}>
                <div style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.1, color: t.color }}>{t.icon} {x.v}</div>
                <div style={{ fontSize: 12.5, color: '#A8A8A8', marginTop: 6, fontWeight: 600 }}>{l}</div>
                <div style={{ fontSize: 11.5, color: '#8A8A8A' }}>target {x.t}</div>
              </div>
            )
          })}
        </div>
        <Legend />
      </section>

      <section style={{ ...ui.card, padding: 20 }}>
        <Step n={2} title="One win, one lesson" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
          {[['win', 'Win'], ['lesson', 'Lesson']].map(([f, l]) => (
            <div key={f}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span style={ui.hint}>{l}</span><Tag row={row} field={f} />
              </div>
              <input aria-label={`${l} for ${row.name}`} disabled={!edit} value={val(f)} onChange={set(f)} onBlur={() => saveField(row, f)}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} placeholder="Type what they say" style={box(f)} />
            </div>
          ))}
        </div>
      </section>

      <section style={{ ...ui.card, padding: 20 }}>
        <Step n={3} title="Last commitment: did you do it?" />
        {row.last ? (
          <>
            <div style={{ fontSize: 18, lineHeight: 1.45 }}>{row.last.text}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {RESULTS.map(([v, l]) => {
                const on = row.last.result === v
                return (
                  <button key={v} disabled={!edit} onClick={() => mark(row, v)} aria-pressed={on}
                    style={{ ...markBtn, ...(on ? { background: RESULT_STYLE[v][0], borderColor: RESULT_STYLE[v][0], color: RESULT_STYLE[v][1] } : {}), cursor: edit ? 'pointer' : 'default' }}>{l}</button>
                )
              })}
            </div>
            {row.last.result === 'cause' && (
              <input aria-label="Reason" disabled={!edit} value={drafts[`${row.id}:reason`] ?? row.causeReason} onChange={set('reason')} onBlur={() => saveReason(row)}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} placeholder="Reason, for example a family emergency" style={field} />
            )}
          </>
        ) : <div style={ui.hint}>{first ? 'First WIG. Nothing to report yet.' : 'No commitment last time.'}</div>}
      </section>

      <section style={{ ...ui.card, padding: 20, border: `1px solid ${GOLD}` }}>
        <Step n={4} title={`New commitment until ${nextDue}`} tag={<Tag row={row} field="commitment" />} />
        <textarea aria-label={`Commitment for ${row.name}`} disabled={!edit} rows={2} value={val('commitment')} onChange={set('commitment')} onBlur={() => saveField(row, 'commitment')}
          placeholder="Type it as they say it. Specific enough to answer yes or no." style={{ ...box('commitment'), resize: 'vertical', paddingTop: 12 }} />
      </section>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <button style={{ ...ui.ghostBtn, visibility: prev ? 'visible' : 'hidden' }} onClick={onPrev}>← {prev ? prev.first || prev.name : ''}</button>
        <button style={ui.goldBtn} onClick={onNext}>{next ? `Next: ${next.first || next.name} →` : 'Group →'}</button>
      </div>
    </div>
  )
}

function GroupPage({ rows, drafts, onOpen, onBack, onNext }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section style={{ ...ui.card, padding: 20 }}>
        <div style={{ ...ui.label, color: GOLD, fontSize: 11 }}>Everyone in this Group</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 900 }}>
            <thead><tr>{['Agent', ...COLS.map(c => c[1]), 'Last commitment', 'New commitment'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const commit = drafts[`${r.id}:commitment`] ?? r.now.commitment
                return (
                  <tr key={r.id}>
                    <td style={td}><button onClick={() => onOpen(i)} style={linkBtn}>{r.first || r.name}</button></td>
                    {COLS.map(([k]) => { const x = r.numbers[k]; return <td key={k} style={{ ...td, fontWeight: 700, fontSize: 16, color: tone(x.v, x.t).color }}>{x.v}</td> })}
                    <td style={{ ...td, minWidth: 180, fontSize: 12.5, color: '#CFCFCF', lineHeight: 1.45 }}>
                      {r.last ? <>{r.last.text}<br />{r.last.result
                        ? <span style={{ ...pill, background: RESULT_STYLE[r.last.result][0], color: RESULT_STYLE[r.last.result][1] }}>{RESULTS.find(x => x[0] === r.last.result)[1]}</span>
                        : <span style={ui.hint}>Not marked</span>}</> : <span style={ui.hint}>None</span>}
                    </td>
                    <td style={{ ...td, minWidth: 180, fontSize: 12.5, color: '#CFCFCF', lineHeight: 1.45 }}>{commit || <span style={ui.hint}>None yet</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div style={ui.hint}>Read everyone’s commitments back once so the whole group hears them.</div>
      </section>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <button style={ui.ghostBtn} onClick={onBack}>← Back</button>
        <button style={ui.goldBtn} onClick={onNext}>Conversion Metrics →</button>
      </div>
    </div>
  )
}

function Scope({ value, onChange }) {
  return (
    <div style={{ display: 'inline-flex', border: '1px solid #444', borderRadius: 22, overflow: 'hidden' }}>
      {[['grp', 'Group'], ['all', 'All Agentship']].map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} aria-pressed={value === k}
          style={{ minHeight: 38, padding: '0 14px', border: 'none', background: value === k ? GOLD : 'transparent', color: value === k ? '#0A0A0A' : '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{l}</button>
      ))}
    </div>
  )
}

// Funnel steps: [made, of, label, standard key]. Same steps and standards as My Plan.
const STEPS = [['na', 'n', 'Nurtures to appointments set', 'nurture'], ['met', 'set', 'Appointments set to gone on', 'set'],
  ['signed', 'met', 'Gone on to clients taken', 'met'], ['uc', 'signed', 'Taken to under contract', 'clients'], ['closed', 'uc', 'Under contract to closed', 'uc']]
const pct = (made, of) => (of ? Math.round((made / of) * 100) : null)
const rateColor = (v, std) => (v == null ? '#8A8A8A' : v >= std ? GREEN : RED)

function ConversionPage({ stats, onBack, onNext }) {
  const [scope, setScope] = useState('grp')
  const nav = (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
      <button style={ui.ghostBtn} onClick={onBack}>← Group</button>
      <button style={ui.goldBtn} onClick={onNext}>Leaderboard →</button>
    </div>
  )
  if (!stats) return <><div style={ui.loading}>Loading the numbers…</div>{nav}</>
  if (stats.error) return <><div style={ui.loading}>{stats.error}</div>{nav}</>
  const rows = stats.rows.filter(r => scope === 'all' || r.inGroup)
  const sum = k => rows.reduce((a, r) => a + r[k], 0)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section style={{ ...ui.card, padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ ...ui.label, color: GOLD, fontSize: 11 }}>Conversion Metrics · {stats.year} year to date</div>
            <div style={{ ...ui.hint, marginTop: 4, maxWidth: 620 }}>How the {scope === 'grp' ? 'group' : 'team'} moves people down the funnel compared with the Agentship standard. <span style={{ color: GREEN }}>Green</span> is at or above standard, <span style={{ color: RED }}>red</span> is below. The gold line on each bar is the standard.</div>
          </div>
          <Scope value={scope} onChange={setScope} />
        </div>
        {STEPS.map(([to, from, label, key]) => {
          const made = sum(to), of = sum(from), v = pct(made, of), std = stats.standard[key]
          return (
            <div key={key} style={{ display: 'grid', gridTemplateColumns: '1fr 90px 90px', gap: 12, alignItems: 'center', padding: '14px 0', borderBottom: '1px solid #2a2a2a' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14.5 }}>{label}</div>
                <div style={{ position: 'relative', height: 12, background: '#0A0A0A', borderRadius: 6, marginTop: 10 }}>
                  <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, v || 0)}%`, background: rateColor(v, std), borderRadius: 6 }} />
                  <div title="Standard" style={{ position: 'absolute', left: `${std}%`, top: -4, bottom: -4, width: 3, background: GOLD, borderRadius: 2 }} />
                </div>
                <div style={{ ...ui.hint, marginTop: 6 }}>{made} of {of}</div>
              </div>
              <div style={{ textAlign: 'center' }}><div style={{ fontSize: 26, fontWeight: 700, color: rateColor(v, std) }}>{v == null ? '—' : `${v}%`}</div><div style={ui.hint}>Actual</div></div>
              <div style={{ textAlign: 'center' }}><div style={{ fontSize: 26, fontWeight: 700, color: GOLD }}>{std}%</div><div style={ui.hint}>Standard</div></div>
            </div>
          )
        })}
        <div style={ui.hint}>Nurtures to appointments set counts only appointments set on a MOTIF nurture. The rest comes from Follow Up Boss deals. Standards come from Headquarters › Coaching › Standards & Groups.</div>
      </section>
      <section style={{ ...ui.card, padding: 20 }}>
        <div style={{ ...ui.label, color: GOLD, fontSize: 11 }}>By agent</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 760 }}>
            <thead><tr>
              <th style={th}>Agent</th>
              {STEPS.map(([, , l, key]) => <th key={key} style={th}>{l.replace(' to ', ' → ')}<div style={{ color: GOLD, textTransform: 'none', letterSpacing: 0 }}>Standard {stats.standard[key]}%</div></th>)}
            </tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td style={{ ...td, fontWeight: 700 }}>{r.name}</td>
                  {STEPS.map(([to, from, , key]) => {
                    const v = pct(r[to], r[from])
                    return <td key={key} style={{ ...td, fontWeight: 700, fontSize: 16, color: rateColor(v, stats.standard[key]) }}>{v == null ? '—' : `${v}%`}<div style={{ ...ui.hint, fontWeight: 400 }}>{r[to]} of {r[from]}</div></td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {nav}
    </div>
  )
}

const LB_COLS = [['n', 'Nurtures'], ['set', 'Appts set'], ['met', 'Gone on'], ['signed', 'Signed'], ['uc', 'Under contract'], ['closed', 'Closed']]
const MEDAL = ['#C9A84C', '#CFCFCF', '#A9774A']

function LeaderboardPage({ stats, onBack, end, ended }) {
  const [scope, setScope] = useState('all')
  const [sort, setSort] = useState('closed')
  const nav = (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
      <button style={ui.ghostBtn} onClick={onBack}>← Conversion Metrics</button>
      {end ? <button style={ui.goldBtn} onClick={end}>End WIG</button> : ended ? <span style={chip}><i className="ti ti-check" aria-hidden="true" /> WIG ended</span> : null}
    </div>
  )
  if (!stats) return <><div style={ui.loading}>Loading the numbers…</div>{nav}</>
  if (stats.error) return <><div style={ui.loading}>{stats.error}</div>{nav}</>
  const order = LB_COLS.map(c => c[0])
  const rows = stats.rows.filter(r => scope === 'all' || r.inGroup).slice()
    // Ties break on the next column to the left, then by name.
    .sort((a, b) => (b[sort] - a[sort]) || order.slice().reverse().reduce((x, k) => x || (b[k] - a[k]), 0) || a.name.localeCompare(b.name))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section style={{ ...ui.card, padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ ...ui.label, color: GOLD, fontSize: 11 }}>Leaderboard · {stats.year} year to date</div>
            <div style={{ ...ui.hint, marginTop: 4 }}>Ranked by <b style={{ color: '#FFFFFF' }}>{LB_COLS.find(c => c[0] === sort)[1]}</b>. Click any column to rank by it.</div>
          </div>
          <Scope value={scope} onChange={setScope} />
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: 700 }}>
            <thead><tr>
              <th style={th}>#</th><th style={th}>Agent</th>
              {LB_COLS.map(([k, l]) => (
                <th key={k} style={{ ...th, cursor: 'pointer', whiteSpace: 'nowrap', color: k === sort ? GOLD : th.color }} onClick={() => setSort(k)}>{l}{k === sort ? ' ▼' : ''}</th>
              ))}
            </tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td style={{ ...td, boxShadow: scope === 'all' && r.inGroup ? `inset 3px 0 0 ${GOLD}` : 'none' }}>
                    <span style={{ width: 30, height: 30, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13, background: MEDAL[i] || '#2a2a2a', color: i < 3 ? '#0A0A0A' : '#FFFFFF' }}>{i + 1}</span>
                  </td>
                  <td style={{ ...td, fontWeight: 700, whiteSpace: 'nowrap' }}>{r.name} {r.last ? r.last[0] + '.' : ''}</td>
                  {LB_COLS.map(([k]) => <td key={k} style={{ ...td, fontWeight: 700, fontSize: 16, background: k === sort ? 'rgba(201,168,76,0.08)' : 'transparent' }}>{r[k]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {scope === 'all' && <div style={ui.hint}><span style={{ color: GOLD }}>▎</span> Gold edge marks the agents in this WIG.</div>}
        <div style={ui.hint}>Nurtures are MOTIF nurtures, the same count as Win the Day. Everything else comes from Follow Up Boss deals.</div>
      </section>
      {nav}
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
      <span>Month to date</span>
    </div>
  )
}

const sel = { minHeight: 44, padding: '0 12px', borderRadius: 10, border: '1px solid #444', background: '#161616', color: '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 13, fontWeight: 600 }
const chip = { display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 40, padding: '0 14px', borderRadius: 20, border: `1px solid ${GOLD}`, color: GOLD, fontSize: 13, fontWeight: 700 }
const dot = { width: 8, height: 8, borderRadius: '50%', background: GOLD }
const stepDot = { width: 28, height: 28, borderRadius: '50%', background: GOLD, color: '#0A0A0A', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }
const tabBtn = { minHeight: 42, padding: '0 16px', borderRadius: 22, border: '1px solid #444', background: 'transparent', color: '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 14, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }
const tabOn = { background: GOLD, borderColor: GOLD, color: '#0A0A0A' }
const field = { width: '100%', boxSizing: 'border-box', minHeight: 50, borderRadius: 10, border: '1px solid #444', background: '#0A0A0A', color: '#FFFFFF', padding: '0 14px', fontFamily: 'Montserrat, sans-serif', fontSize: 16 }
const tagStyle = { fontSize: 10.5, fontWeight: 700, borderRadius: 10, padding: '2px 8px' }
const markBtn = { minHeight: 44, padding: '0 18px', borderRadius: 22, border: '1px solid #555', background: 'transparent', color: '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 14, fontWeight: 700 }
const th = { textAlign: 'left', fontSize: 11, color: '#A8A8A8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.6px', padding: '10px 8px', borderBottom: '1px solid #2a2a2a', verticalAlign: 'bottom' }
const td = { padding: '12px 8px', borderBottom: '1px solid #2a2a2a', verticalAlign: 'top' }
const pill = { display: 'inline-block', fontSize: 11, fontWeight: 700, borderRadius: 12, padding: '2px 9px', marginTop: 4 }
const linkBtn = { background: 'none', border: 'none', padding: 0, color: '#FFFFFF', fontWeight: 700, fontSize: 14, fontFamily: 'Montserrat, sans-serif', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3 }
