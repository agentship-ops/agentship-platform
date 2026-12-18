import { useEffect, useState } from 'react'
import { authHeader, GOLD, tone, s as ui } from './wtdUi'
import { Legend } from './WigMode'

// The agent's WIG in Coaching (redesigned Dec 18, 2026). Only their own WIG, never anyone else's:
// the next WIG, their six numbers to read out loud, last commitment, and their prep for this WIG
// (win, lesson, commitment). Prep saves as they type and locks when the leader presses Start WIG;
// anything left blank the leader fills in with them during the meeting. The win also fills a blank
// "One professional win" on a 1:1 within 7 days. Data comes from /api/wig?action=agent.

const fmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o)
const short = iso => fmt(iso, { month: 'short', day: 'numeric' })
const long = iso => fmt(iso, { weekday: 'long', month: 'short', day: 'numeric' })
const LABELS = [['n', 'Nurtures'], ['set', 'Appts set'], ['met', 'Gone on'], ['taken', 'Taken'], ['uc', 'Under contract'], ['closed', 'Closed']]
const RESULT = { done: ['Did it', GOLD, '#0A0A0A'], missed: ['Didn’t', '#F08A8A', '#0A0A0A'], cause: ['Didn’t · for cause', '#555', '#FFFFFF'] }
const ord = n => { const x = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (x[(v - 20) % 10] || x[v] || x[0]) }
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

export default function WigAgent({ agentId, hideStatus }) {
  const [date, setDate] = useState(null)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [form, setForm] = useState({ win: '', lesson: '', commitment: '' })
  const [saved, setSaved] = useState({ win: '', lesson: '', commitment: '' })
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
        if (j.me) { setForm(j.me.now); setSaved(j.me.now) }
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
  const isCurrent = m.date === data.current
  const you = data.self ? 'Your' : `${data.name}’s`
  const when = data.cohort.time ? `${timeLabel(data.cohort.time)} to ${timeLabel(addMinutes(data.cohort.time, data.cohort.minutes || 30))}` : ''

  async function save(k) {
    if (!write || form[k] === saved[k]) return
    setNote('Saving…')
    try {
      const r = await fetch('/api/wig', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ action: 'save', cohortId: data.cohort.id, meetingDate: m.date, [k]: form[k] }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not save.')
      setSaved(s => ({ ...s, [k]: form[k] }))
      setNote('Saved')
    } catch (e) { setNote(e.message) }
    setTimeout(() => setNote(''), 2500)
  }

  const lockMsg = m.cancelled ? `No WIG on ${short(m.date)}${m.cancelledReason ? ` (${m.cancelledReason})` : ''}. Your commitment carries to the next one.`
    : m.started && isCurrent && !m.ended ? 'The WIG has started. Your leader has your prep on screen and can change it during the meeting.'
    : !isCurrent || m.ended ? 'This WIG is over. This is what was recorded.'
    : !data.self ? `You’re viewing ${data.name}’s WIG, exactly as they see it. To change anything, use WIG in the Leader Portal.`
    : ''

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 760 }}>
      <div style={ui.head}>
        <div>
          <h2 style={{ ...ui.h1, fontSize: 20 }}>{data.cohort.name}</h2>
          <div style={ui.sub}>{data.cohort.cadence}{when ? `, ${when}` : ''}</div>
        </div>
        {data.meetings.length > 1 && (
          <select aria-label="Meeting" value={m.date} onChange={e => setDate(e.target.value)} style={sel}>
            {data.meetings.map(x => <option key={x.date} value={x.date}>{short(x.date)}{x.date === data.current ? ' · next' : ''}{x.cancelled ? ' · called off' : ''}</option>)}
          </select>
        )}
      </div>

      {isCurrent && !m.cancelled && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap', background: 'rgba(201,168,76,0.12)', border: '1px solid rgba(201,168,76,0.35)', borderRadius: 12, padding: '16px 18px' }}>
          <div>
            <div style={{ ...ui.label, color: GOLD }}>{m.started && !m.ended ? 'WIG is live now' : 'Next WIG'}</div>
            <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>{long(m.date)}{when ? ` · ${when}` : ''}</div>
            <div style={ui.hint}>{!m.started && write ? 'Fill in your prep before the WIG starts. ' : ''}{data.readOrder ? `${data.self ? 'You read' : data.name + ' reads'} ${ord(data.readOrder)}.` : ''}</div>
          </div>
          {data.cohort.zoom && <a href={data.cohort.zoom} target="_blank" rel="noopener noreferrer" style={{ ...ui.goldBtn, textDecoration: 'none' }}><i className="ti ti-video" aria-hidden="true" /> Join on Zoom</a>}
        </div>
      )}

      {lockMsg && (
        <div style={{ ...ui.banner, fontSize: 13 }}>
          <i className={`ti ${m.cancelled ? 'ti-calendar-off' : !data.self ? 'ti-eye' : 'ti-lock'}`} aria-hidden="true" style={{ color: GOLD, fontSize: 18 }} />
          <div>{lockMsg}</div>
        </div>
      )}

      <section style={ui.card}>
        <div style={{ ...ui.label, color: GOLD }}>{you} numbers{isCurrent ? ' right now' : ''}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(100px, 1fr))', gap: 10 }}>
          {LABELS.map(([k, l]) => {
            const x = me.numbers[k], t = tone(x.v, x.t)
            return (
              <div key={k} style={{ background: '#0A0A0A', borderRadius: 10, padding: 12 }}>
                <div style={{ fontSize: 24, fontWeight: 700, color: t.color }}>{t.icon} {x.v}</div>
                <div style={{ fontSize: 11.5, color: '#A8A8A8', marginTop: 4, fontWeight: 600 }}>{l}</div>
                <div style={{ fontSize: 10.5, color: '#8A8A8A' }}>target {x.t}</div>
              </div>
            )
          })}
        </div>
        <Legend />
        {isCurrent && <div style={ui.hint}>These are what you’ll read out loud. If something looks wrong, fix it in Follow Up Boss before the WIG.</div>}
      </section>

      <section style={ui.card}>
        <div style={{ ...ui.label, color: GOLD }}>Last time {data.self ? 'you' : data.name} committed to</div>
        {me.last ? (
          <>
            <div style={{ fontSize: 16, lineHeight: 1.45 }}>{me.last.text}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: '#A8A8A8', flexWrap: 'wrap' }}>
              {me.last.result
                ? <>Marked by your leader: <span style={{ background: RESULT[me.last.result][1], color: RESULT[me.last.result][2], borderRadius: 12, padding: '3px 10px', fontWeight: 700 }}>{RESULT[me.last.result][0]}</span></>
                : <span>At the WIG, you’ll say whether you did it. One word, no story. Your leader marks it.</span>}
            </div>
          </>
        ) : <div style={ui.hint}>{m.first ? 'This is your first WIG. Make your first commitment below.' : 'No commitment last time.'}</div>}
      </section>

      <section style={{ ...ui.card, border: `1px solid ${GOLD}` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ ...ui.label, color: GOLD }}>{you} WIG prep for {short(m.date)}</div>
          <div style={ui.hint}>{write ? 'Saves as you type · open until the WIG starts' : 'Locked'}</div>
        </div>
        <Field label="My win" value={form.win} disabled={!write} placeholder="One sentence" onChange={v => setForm(f => ({ ...f, win: v }))} onBlur={() => save('win')} />
        {write && <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: 'rgba(124,201,138,0.08)', border: '1px solid rgba(124,201,138,0.3)', borderRadius: 10, padding: '10px 12px', fontSize: 12.5, color: '#CFE9D4', lineHeight: 1.45 }}>
          <i className="ti ti-check" aria-hidden="true" style={{ marginTop: 2 }} />
          <span>Your win also fills in <b>One professional win</b> on your 1:1 prep when your 1:1 is within a week of this WIG, so you won’t type it twice.</span>
        </div>}
        <Field label="My lesson" value={form.lesson} disabled={!write} placeholder="One sentence the group can use" onChange={v => setForm(f => ({ ...f, lesson: v }))} onBlur={() => save('lesson')} />
        <Field label={`I commit to, by ${short(m.next)}`} value={form.commitment} disabled={!write} area placeholder="Specific enough to answer yes or no" onChange={v => setForm(f => ({ ...f, commitment: v }))} onBlur={() => save('commitment')} />
        {note && <div role="status" style={{ ...ui.hint, color: GOLD }}>{note}</div>}
      </section>

      {data.history.filter(h => h.meetingDate < m.date).length > 0 && (
        <section style={ui.card}>
          <div style={{ ...ui.label, color: GOLD }}>{data.self ? 'My' : `${data.name}’s`} past WIGs</div>
          <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr', gap: '10px 14px', fontSize: 13.5, lineHeight: 1.45 }}>
            {data.history.filter(h => h.meetingDate < m.date).map(h => (
              <div key={h.meetingDate} style={{ display: 'contents' }}>
                <div style={{ color: '#A8A8A8', fontSize: 12, fontWeight: 600, paddingTop: 2 }}>{short(h.meetingDate)}</div>
                <div>{h.text}{' '}
                  {h.result
                    ? <span style={{ background: RESULT[h.result][1], color: RESULT[h.result][2], borderRadius: 12, padding: '2px 9px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{RESULT[h.result][0]}</span>
                    : <span style={ui.hint}>· not marked yet</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {!hideStatus && <div style={{ ...ui.card, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 14 }}>
          My commitments: <b style={{ color: GOLD }}>{me.status.decided ? `${me.status.kept} of ${me.status.decided} kept` : 'none answered yet'}</b> · {me.status.label}
        </span>
        <span style={ui.hint}>Last {me.status.weeks} weeks</span>
      </div>}
    </div>
  )
}

function Field({ label, value, onChange, onBlur, placeholder, disabled, area }) {
  const style = { minHeight: 48, borderRadius: 10, border: '1px solid #444', background: '#0A0A0A', color: disabled ? '#CFCFCF' : '#FFFFFF', padding: area ? '12px' : '0 12px', fontFamily: 'Montserrat, sans-serif', fontSize: 15, resize: 'vertical', width: '100%', boxSizing: 'border-box' }
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, color: '#CFCFCF', fontWeight: 600 }}>
      {label}
      {area
        ? <textarea rows={2} value={value} disabled={disabled} placeholder={placeholder} onChange={e => onChange(e.target.value)} onBlur={onBlur} style={style} />
        : <input value={value} disabled={disabled} placeholder={placeholder} onChange={e => onChange(e.target.value)} onBlur={onBlur} style={style} />}
    </label>
  )
}

const sel = { minHeight: 44, padding: '0 12px', borderRadius: 10, border: '1px solid #444', background: '#161616', color: '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 13, fontWeight: 600 }
