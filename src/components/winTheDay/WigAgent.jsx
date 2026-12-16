import { useEffect, useState } from 'react'
import { authHeader, GOLD, tone, s as ui } from './wtdUi'
import { Legend } from './WigMode'

// The agent's view of their WIG: their six numbers to read out loud, one win and one lesson,
// last commitment and how the leader marked it, this commitment, and the room's numbers.
// Data comes from /api/wig?action=agent.

const fmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o)
const short = iso => fmt(iso, { month: 'short', day: 'numeric' })
const LABELS = [['n', 'Nurtures', 'Nur'], ['set', 'Appts set', 'Set'], ['met', 'Gone on', 'Met'], ['taken', 'Taken', 'Tkn'], ['uc', 'Under contract', 'UC'], ['closed', 'Closed', 'Cls']]
const RESULT = { done: ['Did it', GOLD, '#0A0A0A'], missed: ['Didn’t', '#F08A8A', '#0A0A0A'], cause: ['Didn’t · for cause', '#555', '#FFFFFF'] }
const ord = n => { const x = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (x[(v - 20) % 10] || x[v] || x[0]) }

export default function WigAgent({ agentId, hideStatus }) {
  const [date, setDate] = useState(null)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [form, setForm] = useState({ win: '', lesson: '', commitment: '' })
  const [note, setNote] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const q = new URLSearchParams({ action: 'agent' })
        if (date) q.set('date', date)
        if (agentId) q.set('agent', agentId)
        const r = await fetch('/api/wig?' + q, { headers: await authHeader() })
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'Could not load your WIG.')
        if (!alive) return
        setData(j); setErr('')
        if (j.me) setForm(j.me.now)
      } catch (e) { if (alive) setErr(e.message) }
    })()
    return () => { alive = false }
  }, [date, agentId])

  if (err) return <div style={ui.loading}>{err}</div>
  if (!data) return <div style={ui.loading}>Loading your WIG…</div>
  if (!data.inGroup || !data.me) {
    return data.self
      ? <div style={ui.dashed}><b>You’re not in a WIG group.</b><div style={ui.hint}>Leaders and admins: pick an agent in Viewing to see their WIG.</div></div>
      : <div style={ui.dashed}><b>{data.name || 'This agent'} isn’t in a WIG group yet.</b><div style={ui.hint}>Groups are set up by operations@agentship.com.</div></div>
  }

  const m = data.meeting
  const me = data.me
  const write = data.canWrite

  async function save(fields, done) {
    try {
      const r = await fetch('/api/wig', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ action: 'save', cohortId: data.cohort.id, meetingDate: m.date, ...fields }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not save.')
      setNote(done || 'Saved')
    } catch (e) { setNote(e.message) }
    setTimeout(() => setNote(''), 2500)
  }
  const blurSave = k => () => { if (form[k] !== me.now[k]) { me.now[k] = form[k]; save({ [k]: form[k] }) } }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 720 }}>
      <div style={ui.head}>
        <div>
          <h2 style={{ ...ui.h1, fontSize: 20 }}>{data.cohort.name}</h2>
          <div style={ui.sub}>
            {fmt(m.date, { weekday: 'long', month: 'short', day: 'numeric' })}
            {m.cancelled ? ' · No WIG this time' : data.readOrder ? ` · ${data.self ? 'You read' : data.name + ' reads'} ${ord(data.readOrder)}` : ''}
            {m.started && !m.cancelled ? ' · Live now' : ''}
          </div>
        </div>
        {data.meetings.length > 1 && (
          <select aria-label="Meeting" value={m.date} onChange={e => setDate(e.target.value)} style={sel}>
            {data.meetings.map(x => <option key={x.date} value={x.date}>{short(x.date)}{x.date === data.meetings[0].date ? ' · current' : ''}{x.cancelled ? ' · called off' : ''}</option>)}
          </select>
        )}
      </div>

      {!data.self && (
        <div style={{ ...ui.banner, fontSize: 13 }}>
          <i className="ti ti-eye" aria-hidden="true" style={{ color: GOLD, fontSize: 18 }} />
          <div>You’re viewing <b>{data.name}</b>’s WIG, exactly as they see it. To mark or change commitments, use WIG in the Leader Portal.</div>
        </div>
      )}

      {m.cancelled && (
        <div style={ui.banner}>
          <i className="ti ti-calendar-off" aria-hidden="true" style={{ color: GOLD, fontSize: 20 }} />
          <div>No WIG on {short(m.date)}{m.cancelledReason ? ` (${m.cancelledReason})` : ''}. Your commitment carries to the next one.</div>
        </div>
      )}

      <section style={{ ...ui.card, border: `1px solid ${GOLD}` }}>
        <div style={ui.label}>Your numbers · read them out loud</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))', gap: 10 }}>
          {LABELS.map(([k, l]) => {
            const x = me.numbers[k], t = tone(x.v, x.t)
            return (
              <div key={k} style={{ background: '#0A0A0A', borderRadius: 10, padding: 10 }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: t.color }}>{t.icon} {x.v}</div>
                <div style={{ fontSize: 11, color: '#A8A8A8' }}>{l}</div>
                <div style={{ fontSize: 10.5, color: '#8A8A8A' }}>of {x.t}</div>
              </div>
            )
          })}
        </div>
        <div style={ui.hint}>Month to date from Follow Up Boss, {short(data.range.from)} – {fmt(data.range.through, { day: 'numeric' })}. Wrong? Fix it in Follow Up Boss before the WIG.</div>
      </section>

      <section style={ui.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div style={{ ...ui.label, color: GOLD }}>Then: one win, one lesson</div>
          <div style={ui.hint}>One sentence each</div>
        </div>
        <Field label="My win" value={form.win} disabled={!write} placeholder="One sentence" onChange={v => setForm(f => ({ ...f, win: v }))} onBlur={blurSave('win')} />
        <Field label="My lesson" value={form.lesson} disabled={!write} placeholder="One sentence the room can use" onChange={v => setForm(f => ({ ...f, lesson: v }))} onBlur={blurSave('lesson')} />
        <div style={ui.hint}>Your leader keeps these with your WIG record.</div>
      </section>

      <section style={ui.card}>
        <div style={{ ...ui.label, color: GOLD }}>Last time you committed to</div>
        {me.last ? (
          <>
            <div style={{ fontSize: 14, lineHeight: 1.45 }}>{me.last.text}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: '#A8A8A8', flexWrap: 'wrap' }}>
              Marked by your leader in WIG:
              {me.last.result
                ? <span style={{ background: RESULT[me.last.result][1], color: RESULT[me.last.result][2], borderRadius: 12, padding: '3px 10px', fontWeight: 700 }}>{RESULT[me.last.result][0]}</span>
                : <span>not yet</span>}
            </div>
          </>
        ) : <div style={ui.hint}>{m.first ? 'This is your first WIG. Make your first commitment below.' : 'No commitment last time.'}</div>}
      </section>

      <section style={ui.card}>
        <Field label={`I commit to, by ${short(m.next)}`} value={form.commitment} disabled={!write} big
          placeholder="Specific enough to answer yes or no" onChange={v => setForm(f => ({ ...f, commitment: v }))} />
        {write && (
          <button style={{ ...ui.goldBtn, justifyContent: 'center' }} disabled={!form.commitment.trim()}
            onClick={() => { me.now.commitment = form.commitment; save({ commitment: form.commitment }, 'Locked in') }}>
            {me.now.commitment && me.now.commitment === form.commitment ? 'Locked in' : 'Lock it in'}
          </button>
        )}
        {!write && data.self && <div style={ui.hint}>This meeting is closed. Ask your leader if something needs to change.</div>}
        {note && <div role="status" style={{ ...ui.hint, color: GOLD }}>{note}</div>}
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>The room</h3>
        <div style={{ ...ui.card, padding: '4px 12px', gap: 0 }}>
          <div style={{ ...roomGrid, fontSize: 10.5, color: '#A8A8A8', padding: '10px 0 6px', borderBottom: '1px solid #2a2a2a' }}>
            <span>Agent</span>{LABELS.map(([k, , s]) => <span key={k}>{s}</span>)}
          </div>
          {data.room.map(r => (
            <div key={r.id} style={{ ...roomGrid, minHeight: 40, borderBottom: '1px solid #2a2a2a', ...(r.isMe ? { background: '#262626', margin: '0 -12px', padding: '0 12px' } : {}) }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>{r.name}</span>
              {LABELS.map(([k]) => { const x = r.numbers[k]; return <span key={k} style={{ fontSize: 13, fontWeight: 700, color: tone(x.v, x.t).color }}>{x.v}</span> })}
            </div>
          ))}
        </div>
        <Legend />
      </section>

      {!hideStatus && <div style={{ ...ui.card, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 14 }}>
          My commitments: <b style={{ color: GOLD }}>{me.status.decided ? `${me.status.kept} of ${me.status.decided} kept` : 'none answered yet'}</b> · {me.status.label}
        </span>
        <span style={ui.hint}>Last {me.status.weeks} weeks</span>
      </div>}
    </div>
  )
}

function Field({ label, value, onChange, onBlur, placeholder, disabled, big }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: '#A8A8A8', ...(big ? { ...ui.label, color: GOLD, fontSize: 11 } : {}) }}>
      {label}
      <input value={value} disabled={disabled} placeholder={placeholder} onChange={e => onChange(e.target.value)} onBlur={onBlur}
        style={{ minHeight: 46, borderRadius: 10, border: '1px solid #444', background: '#0A0A0A', color: '#FFFFFF', padding: '0 12px', fontFamily: 'Montserrat, sans-serif', fontSize: 14, textTransform: 'none', letterSpacing: 0, fontWeight: 400 }} />
    </label>
  )
}

const sel = { minHeight: 44, padding: '0 12px', borderRadius: 10, border: '1px solid #444', background: '#161616', color: '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 13, fontWeight: 600 }
const roomGrid = { display: 'grid', gridTemplateColumns: '1.6fr repeat(6, minmax(0, 1fr))', gap: 4, alignItems: 'center' }
