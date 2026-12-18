import { useEffect, useState } from 'react'
import { GOLD, RED, s as ui } from './wtdUi'
import {
  fmtDate, dueLabel, submittedLabel, QUESTIONS, WINS, STATE_COLOR, RESULT_COLOR, LEVEL_COLOR,
  ooGet, ooPost, pill, field,
} from './ooUi'
import { PickList } from './OneOnOneAgent'
import PhaseBox from './PhaseBox'
import AgentYear from './AgentYear'

// The leader's coaching page for one agent (Melissa, Dec 18, 2026). Opened from My Agents.
// One page in the order the 1:1 runs: wins, last action, goals vs actuals with conversion rates,
// what's in the works, challenge and support with where to coach, then one action and notes.
// Replaces the separate business plan page, 1:1 panel and Agent Year.
// numbers: goals vs actuals and conversion rates (built in My Agents from the plan and FUB).
// fullPlan: the full business plan card.

const RESULTS = [['done', 'Did it'], ['missed', 'Didn’t'], ['cause', 'For cause']]
const FOCUS_LABEL = { nurture: 'Nurtures', set: 'Appointments set', met: 'Appointments gone on', clients: 'Clients taken' }
const clock = t => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }

export default function AgentCoach({ agentId, name, lane, paceTag, numbers, fullPlan, onBack, onChanged }) {
  const [id, setId] = useState(null)
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [view, setView] = useState('oo')
  const [showPhase, setShowPhase] = useState(false)
  const [showSchedule, setShowSchedule] = useState(false)
  const [action, setAction] = useState('')
  const [notes, setNotes] = useState('')
  const [nextDate, setNextDate] = useState('')
  const [nextTime, setNextTime] = useState('')
  const [note, setNote] = useState('')

  async function load(which = id) {
    try {
      const j = await ooGet(which ? { action: 'oo_leader', agent: agentId, id: which } : { action: 'oo_leader', agent: agentId })
      setD(j); setErr('')
      setAction(j.current?.action || ''); setNotes(j.current?.leaderNotes || '')
    } catch (e) { setErr(e.message) }
  }
  useEffect(() => { setId(null); setView('oo'); load(null) }, [agentId]) // eslint-disable-line react-hooks/exhaustive-deps

  const back = <button type="button" style={{ ...ui.ghostBtnSm, marginBottom: 18 }} onClick={onBack}><i className="ti ti-arrow-left" aria-hidden="true" /> My Agents</button>
  if (err) return <div>{back}<div style={ui.hint}>{err}</div></div>
  if (!d) return <div>{back}<div style={ui.hint}>Loading {name}…</div></div>

  const c = d.current
  const edit = d.canEdit
  const first = d.agent.first || name.split(' ')[0]
  const flash = t => { setNote(t); setTimeout(() => setNote(''), 3000) }
  async function act(body, msg, reload = true) {
    try { await ooPost(body); if (msg) flash(msg); if (reload) { await load(); onChanged && onChanged() } }
    catch (e) { flash(e.message) }
  }
  function go(which) { setId(which); load(which) }
  const idx = c ? d.history.findIndex(h => h.id === c.id) : -1
  const earlier = idx >= 0 ? d.history[idx + 1] : null
  const later = idx > 0 ? d.history[idx - 1] : null
  const prepIn = !!(c && c.submittedAt)
  const snap = c?.snapshot || {}
  const worst = d.diagnosis.worst && d.diagnosis.stages.find(st => st.label === d.diagnosis.worst.label)
  const ph = d.phase
  const schedulingOpen = edit && (showSchedule || !c || !['ready', 'not_yet'].includes(c.state))

  function schedule(moveId) {
    act(moveId ? { action: 'oo_schedule', id: moveId, date: nextDate, time: nextTime } : { action: 'oo_schedule', agentId, date: nextDate, time: nextTime },
      moveId ? 'Moved. Calendar invites updated.' : 'Scheduled. Calendar invites sent.')
    setNextDate(''); setNextTime(''); setShowSchedule(false); setId(null)
  }

  return (
    <div style={{ fontFamily: 'Montserrat, sans-serif', color: '#FFFFFF', maxWidth: 920 }}>
      {back}

      {/* Who, and how they're doing */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: GOLD }}>{lane}</div>
          <h1 style={{ fontSize: 28, margin: '4px 0 10px' }}>{name}</h1>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {paceTag}
            <span style={pill(LEVEL_COLOR[d.status.level])}>Commitments {d.status.label.toLowerCase()}{d.status.misses ? ` · ${d.status.misses} miss${d.status.misses === 1 ? '' : 'es'} in ${d.status.weeks} weeks` : ''}</span>
            {ph && (
              <button type="button" onClick={() => setShowPhase(v => !v)} aria-expanded={showPhase}
                style={{ ...pill(ph.promptDue ? GOLD : '#A8A8A8'), cursor: 'pointer', fontFamily: 'Montserrat, sans-serif' }}>
                Phase {ph.phase} · {FOCUS_LABEL[ph.focus] || 'Nurtures'}{ph.phase === 1 ? ` · ${ph.outside} of ${ph.promptAt}` : ''}{ph.promptDue ? ' · decide on Phase 2' : ''}
                <i className={`ti ${showPhase ? 'ti-chevron-up' : 'ti-chevron-down'}`} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
      {showPhase && ph && <div style={{ marginTop: 12 }}><PhaseBox key={`${ph.phase}-${ph.focus}`} agentId={agentId} first={first} phase={ph} canEdit={edit} onChanged={() => load()} /></div>}

      {/* Views */}
      <div role="tablist" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '18px 0 14px' }}>
        {[['oo', '1:1'], ['plan', 'Full business plan'], ['record', 'Commitment record and wins']].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}
            style={{ minHeight: 40, padding: '0 16px', borderRadius: 8, cursor: 'pointer', fontFamily: 'Montserrat, sans-serif', fontSize: 13, fontWeight: 600,
              border: `1px solid ${view === k ? GOLD : '#444'}`, background: view === k ? 'rgba(201,168,76,0.08)' : 'transparent', color: view === k ? '#FFFFFF' : '#A8A8A8' }}>{l}</button>
        ))}
      </div>

      {view === 'plan' && fullPlan}
      {view === 'record' && <AgentYear agentId={agentId} compact />}

      {view === 'oo' && (
        <>
          {/* Which 1:1: flip through them */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: '#161616', border: `1px solid ${GOLD}`, borderRadius: 12, padding: '10px 12px', marginBottom: 6 }}>
            <button type="button" style={ui.ghostBtnSm} disabled={!earlier} onClick={() => earlier && go(earlier.id)}><i className="ti ti-chevron-left" aria-hidden="true" /> Earlier</button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              <b style={{ fontSize: 15 }}>{c ? `${fmtDate(c.date, { weekday: 'short', month: 'short', day: 'numeric' })}${c.time ? ' · ' + clock(c.time) : ''}` : 'No 1:1 yet'}</b>
              {c && (
                <span style={pill(STATE_COLOR[c.state])}>
                  <i className={`ti ${['ready', 'held'].includes(c.state) ? 'ti-check' : c.state === 'not_yet' ? 'ti-clock' : 'ti-x'}`} aria-hidden="true" />
                  {c.state === 'ready' ? `Prep in · ${submittedLabel(c.submittedAt)}` : c.state === 'not_yet' ? `Prep due ${dueLabel(c.prepDue)}` : c.stateLabel}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {later && <button type="button" style={ui.ghostBtnSm} onClick={() => go(later.id)}>Later <i className="ti ti-chevron-right" aria-hidden="true" /></button>}
              {edit && c && c.state === 'not_yet' && <button type="button" style={ui.ghostBtnSm} onClick={() => setShowSchedule(v => !v)}>Move</button>}
              {edit && c && c.state === 'not_yet' && (
                <button type="button" style={ui.ghostBtnSm}
                  onClick={() => { const why = window.prompt('Calling off this 1:1. It won’t count as a miss. Reason (optional):'); if (why !== null) act({ action: 'oo_cancel', id: c.id, reason: why }, 'Called off') }}>Call off</button>
              )}
              {edit && c && ['ready', 'held'].includes(c.state) && <button type="button" style={ui.ghostBtnSm} onClick={() => setShowSchedule(v => !v)}>Schedule next</button>}
            </div>
          </div>
          {note && <div role="status" style={{ ...ui.hint, color: GOLD, margin: '6px 0' }}>{note}</div>}

          {schedulingOpen && (
            <section style={{ ...ui.card, marginTop: 10 }}>
              <div style={ui.label}>{c && c.state === 'not_yet' && showSchedule ? 'Move this 1:1' : `Schedule ${c ? 'the next' : 'the first'} 1:1 with ${first}`}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input type="date" value={nextDate} min={d.today} onChange={e => setNextDate(e.target.value)} aria-label="Date" style={{ ...field, flex: 1, minWidth: 150, colorScheme: 'dark' }} />
                <input type="time" value={nextTime} onChange={e => setNextTime(e.target.value)} aria-label="Time" style={{ ...field, width: 130, colorScheme: 'dark' }} />
                <button type="button" style={ui.goldBtnSm} disabled={!nextDate || !nextTime} onClick={() => schedule(c && c.state === 'not_yet' && showSchedule ? c.id : null)}>
                  {c && c.state === 'not_yet' && showSchedule ? 'Move it' : 'Schedule'}
                </button>
              </div>
              <div style={ui.hint}>20 minutes, Eastern time. You and {first} each get a calendar invite. Prep is due 8:00 PM the night before.</div>
            </section>
          )}

          {c && !prepIn && <PrepState c={c} first={first} />}

          {/* 1. Wins */}
          <Step n="1" title="Wins and gratitude" meta={`3 min · ${first} reads these`} />
          <section style={ui.card}>
            {prepIn ? WINS.map(([k, l]) => <Ans key={k} q={l} a={c.prep[k]} />) : <div style={ui.hint}>Shows here once {first} submits prep.</div>}
          </section>

          {/* Last action */}
          <Step n="✓" title="Last 1:1’s action" meta="2 min" />
          <section style={ui.card}>
            {d.lastAction ? (
              <>
                <div style={{ fontSize: 14, lineHeight: 1.5 }}>{d.lastAction.text} <span style={ui.hint}>· set {fmtDate(d.lastAction.date, { month: 'short', day: 'numeric' })}</span></div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {RESULTS.map(([v, l]) => {
                    const on = d.lastAction.result === v
                    return <button key={v} disabled={!edit} aria-pressed={on} onClick={() => act({ action: 'oo_mark_action', id: d.lastAction.id, result: on ? null : v })}
                      style={{ minHeight: 36, padding: '0 12px', borderRadius: 8, fontSize: 12.5, fontFamily: 'Montserrat, sans-serif', cursor: edit ? 'pointer' : 'default',
                        border: `1px solid ${on ? RESULT_COLOR[v] : '#555'}`, background: on ? `${RESULT_COLOR[v]}22` : 'transparent', color: on ? RESULT_COLOR[v] : '#FFFFFF', fontWeight: on ? 700 : 400 }}>{l}</button>
                  })}
                </div>
              </>
            ) : <div style={ui.hint}>No action from an earlier 1:1 yet.</div>}
          </section>

          {/* 2. Numbers */}
          <Step n="2" title="Goals vs actuals" meta="From the plan and Follow Up Boss" />
          {numbers || <section style={ui.card}><div style={ui.hint}>No locked-in business plan for this year yet, so there are no goals to compare. The full business plan tab shows what’s there.</div></section>}

          {/* 3. In the works */}
          <Step n="3" title="What’s in the works" meta={prepIn ? 'As of the prep · green = moved since' : ''} />
          <section style={ui.card}>
            {prepIn ? (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                  <PickList title="Clients taken this month" items={snap.taken || []} empty="None" foot={snap.sourceMix ? `Source mix: ${snap.sourceMix}` : ''} />
                  <PickList title="Under contract this month" items={snap.uc || []} empty="None" />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                  <PickList title={`${first}’s next 4 clients taken`} items={c.picks.filter(p => p.kind === 'next')} rating empty="None picked" />
                  <PickList title="Expected under contract in 30 days" items={c.picks.filter(p => p.kind === 'uc30')} empty="None picked" />
                </div>
              </>
            ) : <div style={ui.hint}>Shows here once {first} submits prep.</div>}
          </section>

          {/* 4. Challenge, plan, support + where to coach */}
          <Step n="4" title="Challenge, plan and support" meta="12 min · diagnose" />
          <section style={ui.card}>
            {prepIn ? QUESTIONS.map(([k, l]) => <Ans key={k} q={l} a={c.prep[k]} />) : <div style={ui.hint}>{first}’s answers show here once prep is submitted.</div>}
            {worst ? (
              <div style={{ background: '#0A0A0A', borderLeft: `3px solid ${GOLD}`, borderRadius: 8, padding: '10px 12px', fontSize: 13.5, lineHeight: 1.5 }}>
                <b>Where to coach:</b> {worst.label} is {first}’s weakest step over the last 12 months ({worst.you}% vs the {worst.std}% standard). {d.diagnosis.worst.coach}
              </div>
            ) : <div style={ui.hint}>Not enough activity in the last 12 months to name a weakest step yet.</div>}
          </section>

          {/* 5. One action */}
          <Step n="5" title="One action, written down" meta="3 min" />
          <section style={ui.card}>
            {c && ['ready', 'held'].includes(c.state) ? (
              <label style={{ ...ui.label, display: 'flex', flexDirection: 'column', gap: 8 }}>{first}’s one action before the next 1:1
                <input disabled={!edit} value={action} onChange={e => setAction(e.target.value)} onBlur={() => action !== (c.action || '') && act({ action: 'oo_update', id: c.id, actionText: action }, 'Saved', false)}
                  placeholder="Specific, yes-or-no action" style={{ ...field, textTransform: 'none', letterSpacing: 0, fontWeight: 400 }} />
              </label>
            ) : <div style={ui.hint}>The action opens once prep is in.</div>}
            {c && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={ui.label}>Your notes</div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#A8A8A8', minHeight: 40, cursor: edit ? 'pointer' : 'default' }}>
                    <input type="checkbox" disabled={!edit} checked={!!c.notesShared} onChange={e => act({ action: 'oo_update', id: c.id, notesShared: e.target.checked }, e.target.checked ? `Shared with ${first}` : 'Private again')}
                      style={{ width: 18, height: 18, accentColor: GOLD }} />
                    Share with {first}
                  </label>
                </div>
                <textarea disabled={!edit} value={notes} onChange={e => setNotes(e.target.value)} onBlur={() => notes !== (c.leaderNotes || '') && act({ action: 'oo_update', id: c.id, leaderNotes: notes }, 'Saved', false)}
                  rows={4} placeholder="Private unless you share them" style={{ ...field, resize: 'vertical' }} />
              </>
            )}
            {edit && c && c.state === 'ready' && (
              <button type="button" style={{ ...ui.goldBtn, justifyContent: 'center' }} onClick={() => act({ action: 'oo_held', id: c.id }, 'Marked held')}>Mark 1:1 held</button>
            )}
            {c && c.state === 'held' && <div style={{ ...ui.hint, color: '#7CC98A' }}><i className="ti ti-check" aria-hidden="true" /> Held.</div>}
          </section>
        </>
      )}
    </div>
  )
}

function Step({ n, title, meta }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '22px 0 10px' }}>
      <span style={{ width: 28, height: 28, borderRadius: '50%', background: GOLD, color: '#0A0A0A', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{n}</span>
      <span style={{ fontSize: 17, fontWeight: 700 }}>{title}</span>
      {meta && <span style={{ marginLeft: 'auto', fontSize: 12, color: '#A8A8A8', fontWeight: 600, textAlign: 'right' }}>{meta}</span>}
    </div>
  )
}

function Ans({ q, a }) {
  return <div><div style={{ fontSize: 12, fontWeight: 600, color: '#A8A8A8' }}>{q}</div><div style={{ fontSize: 14, lineHeight: 1.5, marginTop: 2 }}>{a || '—'}</div></div>
}

function PrepState({ c, first }) {
  if (c.state === 'not_yet') return <div style={{ ...ui.dashed, marginTop: 10 }}><b>{first}’s prep isn’t in yet.</b><div style={ui.hint}>It’s due {dueLabel(c.prepDue)}. If it’s not in by then, this 1:1 is cancelled and counts as a miss.</div></div>
  if (c.state === 'not_prepared') return <div style={{ ...ui.dashed, borderColor: '#F08A8A66', marginTop: 10 }}><b style={{ color: RED }}>Cancelled · not prepared.</b><div style={ui.hint}>{first} didn’t submit prep by {dueLabel(c.prepDue)}, so this 1:1 doesn’t happen. It counts as a missed commitment.</div></div>
  if (c.state === 'cancelled') return <div style={{ ...ui.dashed, marginTop: 10 }}><b>Called off.</b><div style={ui.hint}>{c.cancelReason || 'This 1:1 was called off.'} It doesn’t count as a miss.</div></div>
  return null
}
