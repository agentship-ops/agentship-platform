import { useEffect, useState } from 'react'
import { GOLD, s as ui } from './wtdUi'
import { Financial, PickList } from './OneOnOneAgent'
import PhaseBox from './PhaseBox'
import {
  fmtDate, dueLabel, submittedLabel, QUESTIONS, WINS, STATE_COLOR, RESULT_COLOR, RESULT_LABEL, LEVEL_COLOR,
  ooGet, ooPost, pill, field, histRow,
} from './ooUi'

// The leader's 1:1 panel for one agent, opened from My Agents in the Leader Portal.
// Left: what the agent submitted, frozen at the time. Right: run of show, last action,
// diagnosis, the one action, notes, history, mark held, and scheduling.

const RESULTS = [['done', 'Did it'], ['missed', 'Didn’t'], ['cause', 'Didn’t · for cause']]
const ROS = [['Open: the agent reads question 1', '3 min'], ['Last 1:1 action: did it or didn’t?', '2 min'], ['Diagnose: questions 4 to 6 against the funnel', '12 min'], ['One action, written down', '3 min']]

const clock = t => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }

export default function OneOnOnePanel({ agentId, onClose, onChanged }) {
  const [id, setId] = useState(null)
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [action, setAction] = useState('')
  const [notes, setNotes] = useState('')
  const [nextDate, setNextDate] = useState('')
  const [nextTime, setNextTime] = useState('')

  async function load(which = id) {
    try {
      const j = await ooGet(which ? { action: 'oo_leader', agent: agentId, id: which } : { action: 'oo_leader', agent: agentId })
      setD(j); setErr('')
      setAction(j.current?.action || ''); setNotes(j.current?.leaderNotes || '')
    } catch (e) { setErr(e.message) }
  }
  useEffect(() => { setId(null); load(null) }, [agentId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div style={wrap}><div style={ui.hint}>{err}</div></div>
  if (!d) return <div style={wrap}><div style={ui.hint}>Loading the 1:1…</div></div>

  const c = d.current
  const edit = d.canEdit
  const flash = t => { setNote(t); setTimeout(() => setNote(''), 3000) }
  async function act(body, msg, reload = true) {
    try { await ooPost(body); if (msg) flash(msg); if (reload) { await load(); onChanged && onChanged() } }
    catch (e) { flash(e.message) }
  }
  const first = d.agent.first

  return (
    <div style={wrap}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <div style={ui.label}>1:1 · 20 minutes</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{d.agent.name}{c ? ` · ${fmtDate(c.date)}${c.time ? ' · ' + clock(c.time) : ''}` : ''}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {c && (
            <span style={pill(STATE_COLOR[c.state])}>
              <i className={`ti ${['ready', 'held'].includes(c.state) ? 'ti-check' : c.state === 'not_yet' ? 'ti-clock' : 'ti-x'}`} aria-hidden="true" />
              {c.state === 'ready' ? `Ready · submitted ${submittedLabel(c.submittedAt)}` : c.state === 'not_yet' ? `Prep due ${dueLabel(c.prepDue)}` : c.stateLabel}
            </span>
          )}
          {d.history.length > 1 && (
            <select aria-label="Pick a 1:1" value={c?.id || ''} onChange={e => { setId(e.target.value); load(e.target.value) }} style={{ ...field, width: 'auto', minHeight: 40, fontSize: 13 }}>
              {d.history.map(h => <option key={h.id} value={h.id}>{fmtDate(h.date)} · {h.stateLabel}</option>)}
            </select>
          )}
          {onClose && <button style={ui.ghostBtnSm} onClick={onClose}><i className="ti ti-x" aria-hidden="true" /> Close</button>}
        </div>
      </div>
      {note && <div role="status" style={{ ...ui.hint, color: GOLD, marginBottom: 10 }}>{note}</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        {/* What the agent submitted */}
        <div style={{ flex: '999 1 480px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!c && <div style={ui.dashed}><b>No 1:1s with {first} yet.</b><div style={ui.hint}>Pick a date on the right to schedule the first one.</div></div>}
          {c && c.state === 'not_yet' && <div style={ui.dashed}><b>{first}’s prep isn’t in yet.</b><div style={ui.hint}>It’s due {dueLabel(c.prepDue)}. If it’s not in by then, this 1:1 is cancelled and counts as a miss.</div></div>}
          {c && c.state === 'not_prepared' && <div style={{ ...ui.dashed, borderColor: '#F08A8A66' }}><b style={{ color: '#F08A8A' }}>Cancelled · not prepared.</b><div style={ui.hint}>{first} didn’t submit prep by {dueLabel(c.prepDue)}, so this 1:1 doesn’t happen. It counts as a missed commitment. Schedule the next one on the right.</div></div>}
          {c && c.state === 'cancelled' && <div style={ui.dashed}><b>Called off.</b><div style={ui.hint}>{c.cancelReason || 'This 1:1 was called off.'} It doesn’t count as a miss.</div></div>}
          {c && c.submittedAt && (
            <>
              <section style={ui.card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>1. Wins and gratitude</div><div style={{ ...ui.label, color: GOLD }}>{first} reads these to open</div>
                </div>
                {WINS.map(([k, l]) => <Ans key={k} q={l} a={c.prep[k]} />)}
              </section>
              {c.snapshot?.financial && <Financial f={c.snapshot.financial} />}
              <section style={ui.card}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>3. What’s in the works</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                  <PickList title="Taken this month (at prep)" items={c.snapshot?.taken || []} empty="None" foot={c.snapshot?.sourceMix ? `Source mix: ${c.snapshot.sourceMix}` : ''} />
                  <PickList title="Under contract this month (at prep)" items={c.snapshot?.uc || []} empty="None" />
                </div>
                <PickList title="Next 4 clients taken (green = moved since prep)" items={c.picks.filter(p => p.kind === 'next')} rating empty="None picked" />
                <PickList title="Expected under contract in 30 days" items={c.picks.filter(p => p.kind === 'uc30')} empty="None picked" />
              </section>
              <section style={ui.card}>{QUESTIONS.map(([k, l]) => <Ans key={k} q={l} a={c.prep[k]} />)}</section>
            </>
          )}
        </div>

        {/* Leader side */}
        <div style={{ flex: '1 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {d.phase && <PhaseBox key={`${d.phase.phase}-${d.phase.focus}`} agentId={agentId} first={first} phase={d.phase} canEdit={edit} onChanged={() => load()} />}
          {d.capacity && (
            <div style={{ ...ui.banner, alignItems: 'flex-start', fontSize: 13 }}>
              <i className="ti ti-alert-triangle" aria-hidden="true" style={{ color: GOLD, fontSize: 20 }} />
              <div><b>Capacity check.</b> {first}’s plan is {d.capacity.tx} closings. At that level the question isn’t only more hours. It’s leverage: a showing specialist, TC support, or a buyer’s agent.</div>
            </div>
          )}
          <section style={{ ...ui.card, background: '#0A0A0A' }}>
            <div style={{ ...ui.label, color: GOLD }}>Run of show · 20 min</div>
            {ROS.map(([t, m], i) => (
              <div key={t} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13, paddingBottom: 8, borderBottom: i < ROS.length - 1 ? '1px solid #2a2a2a' : 'none' }}>
                <span>{t}</span><span style={{ color: '#A8A8A8', flexShrink: 0 }}>{m}</span>
              </div>
            ))}
          </section>

          <section style={ui.card}>
            <div style={ui.label}>Last 1:1 action{d.lastAction ? ` · ${fmtDate(d.lastAction.date, { month: 'short', day: 'numeric' })}` : ''}</div>
            {d.lastAction ? (
              <>
                <div style={{ fontSize: 13.5 }}>{d.lastAction.text}</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {RESULTS.map(([v, l]) => {
                    const on = d.lastAction.result === v
                    return <button key={v} disabled={!edit} aria-pressed={on} onClick={() => act({ action: 'oo_mark_action', id: d.lastAction.id, result: on ? null : v })}
                      style={{ minHeight: 36, padding: '0 10px', borderRadius: 8, fontSize: 12, fontFamily: 'Montserrat, sans-serif', cursor: edit ? 'pointer' : 'default',
                        border: `1px solid ${on ? RESULT_COLOR[v] : '#444'}`, background: on ? (v === 'done' ? GOLD : `${RESULT_COLOR[v]}26`) : 'transparent',
                        color: on ? (v === 'done' ? '#0A0A0A' : RESULT_COLOR[v]) : '#FFFFFF', fontWeight: on ? 700 : 400 }}>{l}</button>
                  })}
                </div>
              </>
            ) : <div style={ui.hint}>No action from an earlier 1:1.</div>}
            <div style={ui.hint}>Commitment status: <span style={{ color: LEVEL_COLOR[d.status.level] }}>{d.status.label}</span>{d.status.misses ? ` · ${d.status.misses} missed in ${d.status.weeks} weeks` : ''}</div>
          </section>

          <section style={ui.card}>
            <div style={ui.label}>Diagnosis · last 12 months</div>
            {d.diagnosis.stages.map(st => {
              const gap = d.diagnosis.worst && d.diagnosis.worst.label === st.label
              return (
                <div key={st.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: gap ? 700 : 400 }}>
                    <span>{st.label}</span>
                    <span style={{ color: gap ? '#F08A8A' : '#FFFFFF' }}>{st.you == null ? 'Too few' : `${st.you}%`} <span style={{ color: '#A8A8A8', fontWeight: 400 }}>vs {st.std ?? '—'}%</span></span>
                  </div>
                  <div style={{ height: 8, background: '#2a2a2a', borderRadius: 4, overflow: 'hidden', marginTop: 4 }}>
                    <div style={{ height: 8, width: `${st.you || 0}%`, background: gap ? '#F08A8A' : GOLD, borderRadius: 4 }} />
                  </div>
                </div>
              )
            })}
            {d.diagnosis.worst
              ? <div style={{ ...ui.banner, fontSize: 13, padding: '10px 12px' }}><div><b>Biggest gap: {d.diagnosis.worst.label.toLowerCase()}.</b> {d.diagnosis.worst.coach}</div></div>
              : <div style={ui.hint}>Not enough activity yet to name a gap. “Too few” means fewer than 3 at that step.</div>}
          </section>

          {c && ['ready', 'held'].includes(c.state) && (
            <section style={ui.card}>
              <label style={{ ...ui.label, display: 'flex', flexDirection: 'column', gap: 8 }}>One action before the next 1:1
                <input disabled={!edit} value={action} onChange={e => setAction(e.target.value)} onBlur={() => action !== (c.action || '') && act({ action: 'oo_update', id: c.id, actionText: action }, 'Saved', false)}
                  placeholder="Specific, yes-or-no action" style={{ ...field, textTransform: 'none', letterSpacing: 0, fontWeight: 400 }} />
              </label>
              <div style={ui.hint}>Shows on {first}’s 1:1 tab and Command Center until the next 1:1.</div>
            </section>
          )}

          {c && (
            <section style={ui.card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={ui.label}>Leader notes</div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#A8A8A8', minHeight: 40, cursor: edit ? 'pointer' : 'default' }}>
                  <input type="checkbox" disabled={!edit} checked={!!c.notesShared} onChange={e => act({ action: 'oo_update', id: c.id, notesShared: e.target.checked }, e.target.checked ? `Shared with ${first}` : 'Private again')}
                    style={{ width: 18, height: 18, accentColor: GOLD }} />
                  Share with {first}
                </label>
              </div>
              <textarea disabled={!edit} value={notes} onChange={e => setNotes(e.target.value)} onBlur={() => notes !== (c.leaderNotes || '') && act({ action: 'oo_update', id: c.id, leaderNotes: notes }, 'Saved', false)}
                rows={4} placeholder="Private unless you share them" style={{ ...field, resize: 'vertical' }} />
            </section>
          )}

          {edit && c && c.state === 'ready' && (
            <button style={{ ...ui.goldBtn, justifyContent: 'center' }} onClick={() => act({ action: 'oo_held', id: c.id }, 'Marked held')}>Mark 1:1 held</button>
          )}

          {edit && (
            <section style={ui.card}>
              <div style={ui.label}>{c && c.state === 'not_yet' ? 'Move this 1:1, or schedule another' : 'Schedule the next 1:1'}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input type="date" value={nextDate} min={d.today} onChange={e => setNextDate(e.target.value)} aria-label="Date" style={{ ...field, flex: 1, minWidth: 150, colorScheme: 'dark' }} />
                <input type="time" value={nextTime} onChange={e => setNextTime(e.target.value)} aria-label="Time" style={{ ...field, width: 130, colorScheme: 'dark' }} />
                <button style={ui.ghostBtnSm} disabled={!nextDate || !nextTime} onClick={() => { act({ action: 'oo_schedule', agentId, date: nextDate, time: nextTime }, 'Scheduled. Calendar invites sent.'); setNextDate(''); setNextTime('') }}>Schedule</button>
                {c && c.state === 'not_yet' && <button style={ui.ghostBtnSm} disabled={!nextDate || !nextTime} onClick={() => { act({ action: 'oo_schedule', id: c.id, date: nextDate, time: nextTime }, 'Moved. Calendar invites updated.'); setNextDate(''); setNextTime('') }}>Move this one</button>}
              </div>
              <div style={ui.hint}>Twice a month, 20 minutes, Eastern time. You and {first} each get a calendar invite. Prep is due 8:00 PM the night before{nextDate ? ` (${dueLabel(`${new Date(new Date(nextDate + 'T12:00:00Z').getTime() - 86400000).toISOString().slice(0, 10)}T20:00`)})` : ''}.</div>
              {c && c.state === 'not_yet' && (
                <button style={{ ...ui.ghostBtnSm, alignSelf: 'flex-start' }}
                  onClick={() => { const why = window.prompt('Calling off this 1:1. It won’t count as a miss. Reason (optional):'); if (why !== null) act({ action: 'oo_cancel', id: c.id, reason: why }, 'Called off') }}>
                  Call off this 1:1
                </button>
              )}
            </section>
          )}

          <section style={ui.card}>
            <div style={ui.label}>History</div>
            {d.history.length ? d.history.map(h => (
              <div key={h.id} style={histRow}>
                <span>{fmtDate(h.date, { month: 'short', day: 'numeric' })}</span>
                <span style={{ color: STATE_COLOR[h.state], fontWeight: 600 }}>{h.stateLabel}{h.state === 'held' && h.hasAction ? ` · action ${h.actionResult ? RESULT_LABEL[h.actionResult].toLowerCase() : 'open'}` : ''}</span>
              </div>
            )) : <div style={ui.hint}>No 1:1s yet.</div>}
          </section>
        </div>
      </div>
    </div>
  )
}

function Ans({ q, a }) {
  return <div><div style={{ fontSize: 12, fontWeight: 600, color: '#A8A8A8' }}>{q}</div><div style={{ fontSize: 13.5, lineHeight: 1.5 }}>{a || '—'}</div></div>
}
const wrap = { borderTop: '1px solid #2a2a2a', background: '#111111', padding: '22px 24px 28px', fontFamily: 'Montserrat, sans-serif', color: '#FFFFFF', marginTop: 18, borderRadius: 12 }
